const target = new URL('./mani.html', location.href)
target.search = location.search
target.searchParams.set('camera', 'original')
target.hash = location.hash || '#/live'
const fallback = document.getElementById('camera')
if (fallback) fallback.href = target.href
location.replace(target.href)
