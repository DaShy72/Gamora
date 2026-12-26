# Gamora — аркадний сервіс для компаній

Django-застосунок із грою **RAGE**: ведучий створює кімнату, сканує QR і отримує адмін-панель на телефоні, гравці приєднуються за QR, обирають ім'я та аватар, кричать у мікрофон, а на екрані гонки йде таймер і визначається переможець.

## Що вже підготовлено до деплою

- Прод-налаштування через змінні оточення (`DEBUG`, `SECRET_KEY`, `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `DATA_DIR`).
- Django 5.2 LTS + `Dockerfile` на `python:3.12-slim` + Gunicorn + WhiteNoise (статика роздається без Nginx).
- `render.yaml` (Blueprint для Render) і `railway.json` (Railway), інструкції для Fly.io нижче.
- Динамічна генерація QR-кодів (PNG на льоту, файли на диск не пишуться — працює на PaaS з ефемерною ФС).
- Автоматичне визначення HTTPS за проксі PaaS (`X-Forwarded-Proto`), secure-cookies, HSTS і редирект на HTTPS у продакшені.
- Health-check `/healthz/` (не залежить від БД та HTTPS-редиректу) для Render/Railway/Fly.
- SQLite із налаштовуваною папкою `DATA_DIR`, режим WAL і `busy_timeout` для одночасних запитів.
- Рівні гучності приймаються лише від сесії того гравця, який їх надіслав.
- `.gitignore` і окремий git-репозиторій у папці проєкту.

## Локальний запуск

У проєкті вже є локальний `.env` (у git не потрапляє):

```env
DEBUG=True
SECRET_KEY=local-dev-secret-key-gamora
ALLOWED_HOSTS=*
```

```powershell
cd C:\Users\shyfe\PycharmProjects\Gamora
py manage.py runserver 0.0.0.0:8000
```

Для тесту з телефона в тій самій Wi-Fi мережі відкривай на комп'ютері `http://127.0.0.1:8000/` — QR-коди автоматично підставлять локальний IP комп'ютера. Пам'ятай: мікрофон на телефоні за `http://<LAN-IP>` браузер блокує (потрібен HTTPS або прапорець Chrome `chrome://flags/#unsafely-treat-insecure-origin-as-secure`).

## Деплой на Render (рекомендовано, найпростіше)

1. Завантаж репозиторій на GitHub.
2. У Render: **New + → Blueprint** → обери репозиторій. Render сам прочитає `render.yaml`.
   - Якщо ім'я `gamora` зайняте на `onrender.com`, зміни `name: gamora` у `render.yaml` на унікальне, наприклад `gamora-твій-нік`.
3. Натисни **Apply**. Render збере Docker-образ і видасть HTTPS-адресу виду `https://gamora-xxx.onrender.com`.
4. Відкривай цю HTTPS-адресу на комп'ютері й телефоні — мікрофон на телефоні запрацює, бо браузер бачить захищене з'єднання.

Що робить `render.yaml`: генерує `SECRET_KEY`, встановлює `DEBUG=False`, `DATA_DIR=/app/data` і health-check `/healthz/`.

**Важливо про SQLite на Render Free:** безкоштовний інстанс засинає після простою й перестворює файлову систему при кожному деплої/пробудженні — кімнати та гравці обнуляються. Для гри це зазвичай не критично (кімнати тимчасові). Якщо потрібно зберігати дані між деплоями — перейди на платний план `starter` і розкоментуй `disk` у `render.yaml` (тоді `DATA_DIR=/app/data` вже налаштовано).

## Деплой на Railway

1. **New Project → Deploy from GitHub repo** — Railway візьме `Dockerfile` і health-check `/healthz/` із `railway.json`.
2. У **Variables** додай:
   - `SECRET_KEY` — довгий випадковий рядок;
   - `DEBUG=False`;
   - `DATA_DIR=/app/data`.
3. У **Settings → Networking → Generate Domain** — отримаєш HTTPS-домен `https://<name>.up.railway.app`.
4. Опційно: додай **Volume**, змонтуй у `/app/data` (тримай 1 репліку — SQLite не любить кілька інстансів).

## Деплой на Fly.io

```powershell
fly launch            # обери унікальне ім'я, internal port 8000, не створюй Postgres
fly volumes create gamora_data --size 1 --region fra   # опційно, для збереження SQLite
fly secrets set SECRET_KEY="довгий-випадковий-рядок"
fly deploy
```

Приклад `fly.toml`:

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

HTTPS-адреса буде `https://<app-name>.fly.dev`. Для SQLite тримай один інстанс (`fly scale count 1`).

## Змінні оточення

| Змінна | Обов'язкова | Опис |
|---|---|---|
| `SECRET_KEY` | Так (при `DEBUG=False`) | Секретний ключ Django. На Render генерується сам, на Railway/Fly задай вручну. |
| `DEBUG` | Ні | `False` у продакшені. |
| `ALLOWED_HOSTS` | Ні | Через кому. Домени Render/Railway/Fly додаються автоматично. Власний домен — допиши сюди. |
| `CSRF_TRUSTED_ORIGINS` | Ні | Через кому, з `https://`. Потрібно лише для власного домену. |
| `DATA_DIR` | Ні | Папка для `db.sqlite3` і `media` (за замовчуванням папка проєкту). У Docker `DATA_DIR=/app/data`. |
| `SECURE_SSL_REDIRECT` | Ні | За замовчуванням `True` при `DEBUG=False`. |

Згенерувати `SECRET_KEY`:

```powershell
py -c "import secrets; print(secrets.token_urlsafe(50))"
```

## Як працює HTTPS і мікрофон

PaaS-платформи самі видають домен і TLS-сертифікат Let's Encrypt. Застосунок довіряє заголовку `X-Forwarded-Proto` від проксі, тому:
- `request.scheme` = `https`, QR-коди в продакшені кодують `https://...`;
- CSRF-форми працюють;
- cookies позначаються `Secure`;
- HTTP автоматично редиректиться на HTTPS.

Завдяки цьому `getUserMedia` (мікрофон) на телефоні працює без додаткових налаштувань.

## Git і GitHub

Репозиторій уже ініціалізовано всередині `C:\Users\shyfe\PycharmProjects\Gamora` (гілка `main`), зміни закомічено. Залишилось підключити GitHub:

```powershell
cd C:\Users\shyfe\PycharmProjects\Gamora
git remote add origin https://github.com/<твій-нік>/<репозиторій>.git
git branch -M main
git push -u origin main
```

До репозиторію не потрапляють: `.env`, `db.sqlite3`, `media/`, `staticfiles/`, `.venv/`, `__pycache__/`.

## Структура деплой-файлів

- `Dockerfile` — збірка образу, `collectstatic`, міграції та запуск Gunicorn.
- `render.yaml` — Blueprint для Render.
- `railway.json` — конфіг Railway (Dockerfile + health-check).
- `.dockerignore`, `.gitignore`, `.env.example` — службові файли.
- `gamora/settings.py` — прод-налаштування, читає змінні оточення й локальний `.env`.
