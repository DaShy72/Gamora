from django.urls import path
from . import views

urlpatterns = [
    path('', views.welcome, name='welcome'),
    path('healthz/', views.healthz, name='healthz'),
    path('healthz', views.healthz, name='healthz_no_slash'),
]
