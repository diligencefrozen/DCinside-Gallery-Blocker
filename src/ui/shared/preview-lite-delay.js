(() => {
  "use strict";
  const controls = document.getElementById('previewLiteDelayControls');
  if (!controls) return;
  const number = document.getElementById('previewLiteDelayNum');
  const slider = document.getElementById('previewLiteDelayRange');
  const status = document.getElementById('previewLiteDelayStatus');
  const presets = [...controls.querySelectorAll('button')];
  const schema = globalThis.DCBSettingsSchema;
  const cache = globalThis.DCBUiSettingsCache;
  const key = 'previewLiteDelay';
  const fallback = schema.defaults[key];
  const valueOf = button => button.hasAttribute('data-default') ? fallback : Number(button.dataset.seconds);
  let saved = fallback;
  let pending = 0;
  let queue = Promise.resolve();

  function display(value, editing = false) {
    if (!editing) number.value = String(value);
    slider.value = String(value);
    slider.setAttribute('aria-valuetext',value === 0 ? '즉시' : value + '초');
    for (const button of presets) button.setAttribute('aria-pressed',String(valueOf(button) === value));
  }

  function sync(settings) {
    controls.disabled = settings.previewEnabled === false || settings.previewLiteEnabled === false;
    saved = schema.normalize(key, settings[key] ?? fallback);
    if (!pending) display(saved);
    status.textContent = controls.disabled ? '페이지 미리보기와 미리보기 라이트를 켜면 조절할 수 있습니다.' : '';
  }

  // Commit one value per edit or slider gesture, not every pointer movement.
  function save(value) {
    if (controls.disabled) return;
    if (!schema.valid(key,value)) {
      display(saved);
      status.textContent = '0~500초 사이의 값을 소수 첫째 자리까지 입력해 주세요.';
      return;
    }
    display(value);
    status.textContent = '';
    if (!pending && saved === value) return;
    pending++;
    queue = queue.then(async () => {
      try {
        await chrome.storage.sync.set({[key]:value});
        saved = value;
      } catch {
        if (pending === 1) status.textContent = '저장하지 못했습니다. 이전 시간으로 돌아갑니다.';
      } finally {
        if (--pending === 0) display(saved);
      }
    });
  }

  number.addEventListener('input', () => {
    if (number.validity.valid) display(number.valueAsNumber,true);
  });
  number.addEventListener('change', () => save(number.valueAsNumber));
  number.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      number.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      display(saved);
    }
  });
  slider.addEventListener('input', () => display(slider.valueAsNumber));
  slider.addEventListener('change', () => save(slider.valueAsNumber));
  for (const button of presets) button.addEventListener('click', () => save(valueOf(button)));

  sync(cache.read());
  cache.ready.then(() => sync(cache.read()));
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'sync' && (changes[key] || changes.previewEnabled || changes.previewLiteEnabled)) sync(cache.read());
  });
})();
