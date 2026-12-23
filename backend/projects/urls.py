from rest_framework.routers import SimpleRouter

from .api import ProjectView

router = SimpleRouter()
router.register("projects", ProjectView)
urlpatterns = router.urls
