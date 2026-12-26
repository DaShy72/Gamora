from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

urlpatterns = [
    path('admin/', admin.site.urls),
    path('', include('core.urls')),
    path('games/', include(('games.urls', 'games'), namespace='games')),
    path('rage/', include(('rage.urls', 'rage'), namespace='rage')),
] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
