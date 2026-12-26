# Gamora — аркадный сервис для компаний

Django-приложение с игрой **RAGE**: ведущий создаёт комнату, сканирует QR и получает админ-панель, игроки подключаются по QR с телефонов, выбирают имя и аватар, кричат в микрофон, а на экране гонки идёт таймер и определяется победитель.

## Что уже подготовлено для деплоя

- Прод-настройки через переменные окружения (`DEBUG`, `SECRET_KEY`, `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `DATA_DIR`).
- Django 5.2 LTS + `Dockerfile` на `python:3.12-slim` + Gunicorn + WhiteNoise (статика раздаётся без Nginx).
- `render.yaml` (Blueprint для Render) и `railway.json` (Railway), инструкции для Fly.io ниже.
- Динамическая генерация QR-кодов (PNG на лету, файлы на диск не пишутся — работает на PaaS с эфемерной ФС).
- Автоматическое определение HTTPS за прокси PaaS (`X-Forwarded-Proto`), secure-cookies, HSTS и редирект на HTTPS в продакшене.
- Health-check `/healthz/` (не зависит от БД и HTTPS-редиректа) для Render/Railway/Fly.
- SQLite с настраиваемой папкой `DATA_DIR`, режим WAL и `busy_timeout` для одновременных запросов.
- Уровни громкости принимаются только от сессии того игрока, который их отправил.
- `.gitignore` и отдельный git-репозиторий внутри папки проекта.

## Локальный запуск

В проекте уже есть локальный `.env` (в git не попадает):

```env
DEBUG=True
SECRET_KEY=local-dev-secret-key-gamora
ALLOWED_HOSTS=*
```

```powershell
cd C:\Users\shyfe\PycharmProjects\Gamora
py manage.py runserver 0.0.0.0:8000
```

Для теста с телефона в той же Wi-Fi сети открывай на компьютере `http://127.0.0.1:8000/` — QR-коды автоматически подставят локальный IP компьютера. Помни: микрофон на телефоне по `http://<LAN-IP>` браузер блокирует (нужен HTTPS или флаг Chrome `chrome://flags/#unsafely-treat-insecure-origin-as-secure`).

## Деплой на Render (рекомендуется, проще всего)

1. Загрузи репозиторий на GitHub.
2. В Render: **New + → Blueprint** → выбери репозиторий. Render сам прочитает `render.yaml`.
   - Если имя `gamora` занято на `onrender.com`, поменяй `name: gamora` в `render.yaml` на уникальное, например `gamora-твой-ник`.
3. Нажми **Apply**. Render соберёт Docker-образ и выдаст HTTPS-адрес вида `https://gamora-xxx.onrender.com`.
4. Открывай этот HTTPS-адрес на компьютере и телефоне — микрофон на телефоне заработает, так как браузер видит защищённое соединение.

Что делает `render.yaml`: генерирует `SECRET_KEY`, ставит `DEBUG=False`, `DATA_DIR=/app/data` и health-check `/healthz/`.

**Важно про SQLite на Render Free:** бесплатный инстанс засыпает после простоя и пересоздаёт файловую систему при каждом деплое/пробуждении — комнаты и игроки обнуляются. Для игры это обычно не критично (комнаты временные). Если нужно хранить данные между деплоями — перейди на платный план `starter` и раскомментируй `disk` в `render.yaml` (тогда `DATA_DIR=/app/data` уже настроен).

## Деплой на Railway

1. **New Project → Deploy from GitHub repo** — Railway возьмёт `Dockerfile` и health-check `/healthz/` из `railway.json`.
2. В **Variables** добавь:
   - `SECRET_KEY` — длинная случайная строка;
   - `DEBUG=False`;
   - `DATA_DIR=/app/data`.
3. В **Settings → Networking → Generate Domain** — получишь HTTPS-домен `https://<name>.up.railway.app`.
4. Опционально: добавь **Volume**, смонтируй в `/app/data` (держи 1 реплику — SQLite не любит несколько инстансов).

## Деплой на Fly.io

```powershell
fly launch            # выбери уникальное имя, internal port 8000, не создавай Postgres
fly volumes create gamora_data --size 1 --region fra   # опционально, для сохранения SQLite
fly secrets set SECRET_KEY="длинная-случайная-строка"
fly deploy
```

Пример `fly.toml`:

```toml
app = "your-app-name"
primary_region = "fra"

[build]
  dockerfile = "Dockerfile"

[env]
  DEBUG = "False"
  DATA_DIR = "/app/data"

[http_service]
  internal_port = 8000
  force_https = true
  auto_stop_machines = "stop"
  auto_start_machines = true
  min_machines_running = 0

[[http_service.checks]]
  interval = "30s"
  timeout = "5s"
  grace_period = "10s"
  method = "GET"
  path = "/healthz/"

[mounts]
  source = "gamora_data"
  destination = "/app/data"
```

HTTPS-адрес будет `https://<app-name>.fly.dev`. Для SQLite держи один инстанс (`fly scale count 1`).

## Переменные окружения

| Переменная | Обязательна | Описание |
|---|---|---|
| `SECRET_KEY` | Да (при `DEBUG=False`) | Секретный ключ Django. На Render генерируется сам, на Railway/Fly задай вручную. |
| `DEBUG` | Нет | `False` в продакшене. |
| `ALLOWED_HOSTS` | Нет | Через запятую. Домены Render/Railway/Fly добавляются автоматически. Свой домен — допиши сюда. |
| `CSRF_TRUSTED_ORIGINS` | Нет | Через запятую, с `https://`. Нужно только для своего домена. |
| `DATA_DIR` | Нет | Папка для `db.sqlite3` и `media` (по умолчанию папка проекта). В Docker `DATA_DIR=/app/data`. |
| `SECURE_SSL_REDIRECT` | Нет | По умолчанию `True` при `DEBUG=False`. |

Сгенерировать `SECRET_KEY`:

```powershell
py -c "import secrets; print(secrets.token_urlsafe(50))"
```

## Как работает HTTPS и микрофон

PaaS-платформы сами выдают домен и TLS-сертификат Let's Encrypt. Приложение доверяет заголовку `X-Forwarded-Proto` от прокси, поэтому:
- `request.scheme` = `https`, QR-коды в продакшене кодируют `https://...`;
- CSRF-формы работают;
- cookies помечаются `Secure`;
- HTTP автоматически редиректится на HTTPS.

Благодаря этому `getUserMedia` (микрофон) на телефоне работает без дополнительных настроек.

## Git и GitHub

Репозиторий уже инициализирован внутри `C:\Users\shyfe\PycharmProjects\Gamora` (ветка `main`), изменения закоммичены. Осталось подключить GitHub:

```powershell
cd C:\Users\shyfe\PycharmProjects\Gamora
git remote add origin https://github.com/<твой-ник>/<репозиторий>.git
git branch -M main
git push -u origin main
```

В репозиторий не попадают: `.env`, `db.sqlite3`, `media/`, `staticfiles/`, `.venv/`, `__pycache__/`.

## Структура деплой-файлов

- `Dockerfile` — сборка образа, `collectstatic`, миграции и запуск Gunicorn.
- `render.yaml` — Blueprint для Render.
- `railway.json` — конфиг Railway (Dockerfile + health-check).
- `.dockerignore`, `.gitignore`, `.env.example` — служебные файлы.
- `gamora/settings.py` — прод-настройки, читает переменные окружения и локальный `.env`.
