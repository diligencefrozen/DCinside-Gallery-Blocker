// Route quick changes through the original inputs, including their validation and rollback.
const DCBFeatureDiscovery = (() => {
  const root = document.getElementById('discover');
  const more = document.getElementById('discoverMore');
  const index = document.getElementById('discoverIndex');
  const preview = document.getElementById('previewEnabled');
  const quick = new Map();

  function update(item) {
    const {source, toggle, hint, description} = item;
    toggle.checked = source.checked;
    hint.textContent = toggle.checked && !toggle.disabled ? hint.dataset.on : description;
  }

  function sync(source) {
    if (source === preview) {
      document.getElementById('discoverPreview').hidden = preview.checked;
      for (const id of ['previewSplit', 'commentTools']) {
        const item = quick.get(id);
        item.toggle.disabled = !preview.checked;
        update(item);
      }
    }
    const item = quick.get(source.id);
    if (item) update(item);
  }

  for (const toggle of root.querySelectorAll('[data-quick]')) {
    const source = document.getElementById(toggle.dataset.quick);
    const hint = document.getElementById(toggle.getAttribute('aria-describedby'));
    quick.set(source.id, {source, toggle, hint, description: hint.textContent});
    toggle.addEventListener('change', () => {
      if (source.checked !== toggle.checked) source.click();
      sync(source);
    });
    source.addEventListener('change', () => sync(source));
  }
  preview.addEventListener('change', () => sync(preview));

  function expand(open) {
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? '접기' : '모두 보기';
    DCBSettingsMotion.show(index, open ? 'grid' : 'none');
  }
  more.addEventListener('click', () => expand(more.getAttribute('aria-expanded') !== 'true'));
  if (location.hash === '#discover') expand(true);

  return {sync, expand};
})();
