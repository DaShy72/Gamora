from django.urls import path
from . import views

urlpatterns = [
    path('create/', views.create_room, name='create'),
    path('room/<str:code>/', views.lobby, name='lobby'),
    path('host/<str:code>/', views.host_room, name='host'),
    path('race/<str:code>/', views.race_screen, name='race'),
    path('join/<str:code>/', views.join_room, name='join'),
    path('qr/<str:code>/<str:kind>/', views.qr_code, name='qr'),
    path('api/level/', views.update_level, name='api_level'),
    path('api/levels/<str:code>/', views.get_levels, name='api_levels'),
    path('api/start-round/<str:code>/', views.start_round, name='api_start_round'),
    path('results/<str:code>/<int:round_id>/', views.finish_round, name='results'),
]
