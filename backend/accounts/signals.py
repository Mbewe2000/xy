from allauth.account.signals import password_changed, password_reset, password_set
from allauth.usersessions.models import UserSession
from django.conf import settings
from django.contrib.sessions.models import Session
from django.db.models.signals import post_save
from django.dispatch import receiver

from money.category_defaults import STARTER_CATEGORIES
from money.models import Category


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def initialize_categories(instance, created, raw, using, **kwargs):
    if created and not raw and not instance.is_staff:
        Category.objects.using(using).bulk_create(
            [Category(owner=instance, name=name) for name in STARTER_CATEGORIES],
            ignore_conflicts=True,
        )


@receiver(password_changed)
@receiver(password_reset)
@receiver(password_set)
def revoke_sessions(request, user, **kwargs):
    tracked = UserSession.objects.filter(user=user)
    keys = list(tracked.values_list("session_key", flat=True))
    Session.objects.filter(session_key__in=keys).delete()
    tracked.delete()
    if request.user.is_authenticated and request.user.pk == user.pk:
        request.session.flush()
