from django.shortcuts import render


def index(request):
    games = [
        {'name': 'RAGE', 'slug': 'rage', 'description': 'Перевірка гучності: хто голосніше'},
    ]
    return render(request, 'games/index.html', {'games': games})
