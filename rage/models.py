import secrets
import string
import random
from datetime import timedelta
from django.db import models


AVATAR_CHOICES = [
    ('🐱', 'Кіт'),
    ('🐶', 'Пес'),
    ('🦊', 'Лис'),
    ('🐸', 'Жаба'),
    ('🐼', 'Панда'),
    ('🐵', 'Мавпа'),
    ('👾', 'Прибулець'),
    ('🤖', 'Робот'),
    ('🦄', 'Єдиноріг'),
    ('🐙', 'Восьминіг'),
    ('🦁', 'Лев'),
    ('🐯', 'Тигр'),
]

AVATAR_EMOJIS = [value for value, _ in AVATAR_CHOICES]


def generate_room_code(length=6):
    alphabet = string.ascii_uppercase + string.digits
    return ''.join(random.choices(alphabet, k=length))


def generate_host_token():
    return secrets.token_urlsafe(16)


class Room(models.Model):
    STATUS_WAITING = 'waiting'
    STATUS_ACTIVE = 'active'
    STATUS_FINISHED = 'finished'
    STATUS_CHOICES = [
        (STATUS_WAITING, 'Очікування'),
        (STATUS_ACTIVE, 'Гра триває'),
        (STATUS_FINISHED, 'Гра завершена'),
    ]
    code = models.CharField(max_length=8, unique=True, default=generate_room_code)
    host_token = models.CharField(max_length=32, default=generate_host_token)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_WAITING)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.code


class Player(models.Model):
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name='players')
    name = models.CharField(max_length=50)
    avatar = models.CharField(max_length=8, choices=AVATAR_CHOICES, default='🐱')
    joined_at = models.DateTimeField(auto_now_add=True)
    is_mic_alive = models.BooleanField(default=False)
    peak_level = models.PositiveIntegerField(default=0)
    current_level = models.PositiveIntegerField(default=0)
    last_seen = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-peak_level', 'joined_at', 'name']

    def __str__(self):
        return f"{self.name} ({self.room.code})"


class Round(models.Model):
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name='rounds')
    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    duration_sec = models.PositiveIntegerField(default=10)
    winner = models.ForeignKey(Player, on_delete=models.SET_NULL, null=True, blank=True, related_name='won_rounds')

    @property
    def deadline(self):
        return self.started_at + timedelta(seconds=self.duration_sec)

    def __str__(self):
        return f"Round {self.id} in {self.room.code}"
