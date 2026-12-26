from django.http import HttpResponse
from django.shortcuts import render


def welcome(request):
    return render(request, 'core/welcome.html')


def healthz(request):
    """Health-check для Render / Railway / Fly (не залежить від БД та HTTPS-редиректу)."""
    return HttpResponse('ok', content_type='text/plain; charset=utf-8')
