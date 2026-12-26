import json
import secrets
import socket
from datetime import timedelta
from io import BytesIO

import qrcode
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt

from .models import AVATAR_CHOICES, AVATAR_EMOJIS, Player, Room, Round


# ---------------------------------------------------------------------------
# Допоміжні функції
# ---------------------------------------------------------------------------

def _lan_ip():
    """Повертає локальну IP-адресу комп'ютера в мережі (для QR на телефонах)."""
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.connect(('8.8.8.8', 80))
            ip = sock.getsockname()[0]
        finally:
            sock.close()
        if ip and not ip.startswith('127.'):
            return ip
    except OSError:
        pass
    return None


def _public_url(request, path):
    """Будує URL для QR. Якщо комп'ютер відкрито через 127.0.0.1/localhost,
    підставляє LAN-IP, щоб QR працював на телефонах у тій самій мережі."""
    raw_host = request.get_host()
    hostname, sep, port = raw_host.partition(':')
    if hostname.lower() in ('localhost', '127.0.0.1', '0.0.0.0'):
        lan = _lan_ip()
        if lan:
            hostname = lan
        elif hostname == '0.0.0.0':
            hostname = '127.0.0.1'
    host = hostname + (sep + port if sep else '')
    return f'{request.scheme}://{host}{path}'


def _build_qr_urls(request, room):
    """Повертає посилання для QR (генеруються на льоту, без файлів на диску)."""
    join_path = reverse('rage:join', kwargs={'code': room.code})
    host_path = reverse('rage:host', kwargs={'code': room.code})

    join_url = _public_url(request, join_path)
    host_url = _public_url(request, host_path) + f'?key={room.host_token}'

    return {
        'join_url': join_url,
        'host_url': host_url,
        'qr_player_url': reverse('rage:qr', kwargs={'code': room.code, 'kind': 'player'}),
        'qr_host_url': reverse('rage:qr', kwargs={'code': room.code, 'kind': 'host'}),
    }


def _host_session_key(room):
    return f'rage_host_{room.code}'


def _host_authorized(request, room, key=None):
    """Перевіряє, чи має користувач права ведучого (токен у QR або сесія)."""
    candidate = key or request.GET.get('key') or request.session.get(_host_session_key(room))
    if candidate and secrets.compare_digest(str(candidate), room.host_token):
        if key or request.GET.get('key'):
            request.session[_host_session_key(room)] = room.host_token
        return True
    return False


def _current_round(room):
    return room.rounds.order_by('-started_at').first()


def _finalize_if_needed(room):
    """Завершує активний раунд, коли вийшов час, і визначає переможця."""
    active_round = room.rounds.filter(ended_at__isnull=True).order_by('-started_at').first()
    now = timezone.now()
    if room.status == Room.STATUS_ACTIVE and active_round:
        deadline = active_round.started_at + timedelta(seconds=active_round.duration_sec)
        if now >= deadline:
            winner = room.players.order_by('-peak_level', 'joined_at').first()
            active_round.winner = winner
            active_round.ended_at = now
            active_round.save(update_fields=['winner', 'ended_at'])
            room.status = Room.STATUS_FINISHED
            room.save(update_fields=['status'])
    return active_round


def _state_payload(room):
    active_round = _finalize_if_needed(room)
    now = timezone.now()
    latest_round = active_round or _current_round(room)

    remaining_ms = 0
    if room.status == Room.STATUS_ACTIVE and active_round and active_round.ended_at is None:
        deadline = active_round.started_at + timedelta(seconds=active_round.duration_sec)
        remaining_ms = max(0, int((deadline - now).total_seconds() * 1000))

    winner = None
    if room.status == Room.STATUS_FINISHED and latest_round and latest_round.winner_id:
        w = latest_round.winner
        winner = {
            'id': w.id,
            'name': w.name,
            'avatar': w.avatar,
            'peak_level': w.peak_level,
        }

    players = []
    for p in room.players.order_by('-peak_level', 'joined_at'):
        players.append({
            'id': p.id,
            'name': p.name,
            'avatar': p.avatar,
            'current_level': p.current_level,
            'peak_level': p.peak_level,
            'is_mic_alive': p.is_mic_alive,
            'joined_at': p.joined_at.isoformat() if p.joined_at else None,
            'last_seen': p.last_seen.isoformat() if p.last_seen else None,
        })

    return {
        'room_code': room.code,
        'status': room.status,
        'round': {
            'id': latest_round.id,
            'duration_sec': latest_round.duration_sec,
        } if latest_round else None,
        'remaining_ms': remaining_ms,
        'winner': winner,
        'players': players,
        'server_now': now.isoformat(),
    }


def _json_body(request):
    if not request.body:
        return {}
    try:
        return json.loads(request.body)
    except Exception:
        return {}


# ---------------------------------------------------------------------------
# Сторінки
# ---------------------------------------------------------------------------

def create_room(request):
    if request.method == 'POST':
        room = Room.objects.create(status=Room.STATUS_WAITING)
        request.session[_host_session_key(room)] = room.host_token
        return redirect('rage:lobby', code=room.code)
    return render(request, 'rage/create.html')


def lobby(request, code):
    """Головний екран комп'ютера: QR ведучого, QR гравців, список гравців."""
    room = get_object_or_404(Room, code=code)
    if not _host_authorized(request, room, request.GET.get('key')):
        return render(request, 'rage/denied.html', {'room': room}, status=403)

    qr = _build_qr_urls(request, room)
    return render(request, 'rage/lobby.html', {
        'room': room,
        'host_key': room.host_token,
        **qr,
    })


def host_room(request, code):
    """Адмін-панель ведучого (відкривається по QR з ключем)."""
    room = get_object_or_404(Room, code=code)
    if not _host_authorized(request, room, request.GET.get('key')):
        return render(request, 'rage/denied.html', {'room': room}, status=403)

    qr = _build_qr_urls(request, room)
    players = room.players.order_by('-peak_level', 'joined_at')
    return render(request, 'rage/host.html', {
        'room': room,
        'players': players,
        'host_key': room.host_token,
        **qr,
    })


def race_screen(request, code):
    room = get_object_or_404(Room, code=code)
    is_host = _host_authorized(request, room, request.GET.get('key'))
    return render(request, 'rage/race.html', {
        'room': room,
        'is_host': is_host,
        'host_key': room.host_token if is_host else '',
    })


def qr_code(request, code, kind):
    """Генерує PNG QR-код на льоту: kind = 'player' або 'host'."""
    room = get_object_or_404(Room, code=code)

    if kind == 'host':
        if not _host_authorized(request, room, request.GET.get('key')):
            return HttpResponse(status=403)
        target = _public_url(request, reverse('rage:host', kwargs={'code': room.code}))
        target += f'?key={room.host_token}'
    elif kind == 'player':
        target = _public_url(request, reverse('rage:join', kwargs={'code': room.code}))
    else:
        return HttpResponse(status=404)

    img = qrcode.make(target)
    buf = BytesIO()
    img.save(buf, format='PNG')

    response = HttpResponse(buf.getvalue(), content_type='image/png')
    response['Cache-Control'] = 'private, max-age=60'
    return response


def join_room(request, code):
    room = get_object_or_404(Room, code=code)
    session_key = f'rage_player_{room.code}'
    player = None

    player_id = request.session.get(session_key)
    if player_id:
        player = room.players.filter(id=player_id).first()

    if request.method == 'POST' and player is None:
        name = (request.POST.get('name') or '').strip()[:24] or 'Гравець'
        avatar = request.POST.get('avatar') or AVATAR_EMOJIS[0]
        if avatar not in AVATAR_EMOJIS:
            avatar = AVATAR_EMOJIS[0]
        player = Player.objects.create(room=room, name=name, avatar=avatar)
        request.session[session_key] = player.id
        return redirect('rage:join', code=room.code)

    return render(request, 'rage/join.html', {
        'room': room,
        'player': player,
        'joined': player is not None,
        'avatars': AVATAR_CHOICES,
    })


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

@csrf_exempt
def update_level(request):
    if request.method != 'POST':
        return JsonResponse({'status': 'error'}, status=405)
    try:
        data = _json_body(request)
        player = Player.objects.select_related('room').get(id=int(data.get('player_id')))
        level = max(0, min(100, int(data.get('level', 0))))
        peak = max(0, min(100, int(data.get('peak', level))))

        room = player.room
        # Обновлять громкость может только этот игрок (по своей сессии).
        if request.session.get(f'rage_player_{room.code}') != player.id:
            return JsonResponse({'status': 'error', 'message': 'forbidden'}, status=403)

        _finalize_if_needed(room)
        room.refresh_from_db()

        player.current_level = level
        player.is_mic_alive = True
        if room.status == Room.STATUS_ACTIVE and peak > player.peak_level:
            player.peak_level = peak
        player.save(update_fields=['current_level', 'peak_level', 'is_mic_alive', 'last_seen'])
        return JsonResponse({'status': 'ok'})
    except Exception:
        return JsonResponse({'status': 'error'}, status=400)


def get_levels(request, code):
    room = get_object_or_404(Room, code=code)
    return JsonResponse(_state_payload(room))


@csrf_exempt
def start_round(request, code):
    if request.method != 'POST':
        return JsonResponse({'status': 'error'}, status=405)

    room = get_object_or_404(Room, code=code)
    data = _json_body(request)
    key = data.get('key') or request.GET.get('key')
    if not _host_authorized(request, room, key):
        return JsonResponse({'status': 'error', 'message': 'forbidden'}, status=403)

    _finalize_if_needed(room)
    room.refresh_from_db()
    if room.status == Room.STATUS_ACTIVE:
        return JsonResponse({
            'status': 'error',
            'message': 'Гра вже триває',
            'state': _state_payload(room),
        }, status=409)

    try:
        duration = int(data.get('duration', 10))
    except (TypeError, ValueError):
        duration = 10
    duration = max(3, min(120, duration))

    room.players.update(peak_level=0, current_level=0, is_mic_alive=False)
    round_obj = Round.objects.create(room=room, duration_sec=duration)
    room.status = Room.STATUS_ACTIVE
    room.save(update_fields=['status'])

    return JsonResponse({
        'status': 'ok',
        'round_id': round_obj.id,
        'state': _state_payload(room),
    })


def finish_round(request, code, round_id):
    """Ручное завершение раунда ведущим (старая страница результатов)."""
    room = get_object_or_404(Room, code=code)
    if not _host_authorized(request, room, request.GET.get('key')):
        return render(request, 'rage/denied.html', {'room': room}, status=403)
    round_obj = get_object_or_404(Round, id=round_id, room=room)
    latest = room.rounds.order_by('-started_at').first()
    if latest and latest.id == round_obj.id and room.status == Room.STATUS_ACTIVE and round_obj.ended_at is None:
        winner = room.players.order_by('-peak_level', 'joined_at').first()
        round_obj.winner = winner
        round_obj.ended_at = timezone.now()
        round_obj.save(update_fields=['winner', 'ended_at'])
        room.status = Room.STATUS_FINISHED
        room.save(update_fields=['status'])
    return render(request, 'rage/results.html', {
        'room': room,
        'round': round_obj,
        'winner': round_obj.winner,
        'host_key': room.host_token,
    })
