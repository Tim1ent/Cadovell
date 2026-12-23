import './phone-preview.css';

const device = document.querySelector('#device');
const portrait = document.querySelector('#portrait');
const landscape = document.querySelector('#landscape');
const actualSize = document.querySelector('#actual-size');
const dimensions = document.querySelector('#dimensions');
const viewport = document.querySelector('#viewport');
const phone = document.querySelector('.phone');
const frame = document.querySelector('iframe');

let isLandscape = false;

function updatePreview() {
  const [shortSide, longSide] = device.value.split(',').map(Number);
  const [width, height] = isLandscape ? [longSide, shortSide] : [shortSide, longSide];
  frame.width = width;
  frame.height = height;

  const scale = actualSize.checked ? 1 : Math.min(
    1,
    viewport.clientWidth / phone.offsetWidth,
    viewport.clientHeight / phone.offsetHeight,
  );

  viewport.style.setProperty('--scale', scale);
  viewport.style.setProperty('--scaled-width', `${phone.offsetWidth * scale}px`);
  viewport.style.setProperty('--scaled-height', `${phone.offsetHeight * scale}px`);
  const label = `${width} × ${height} px · ${Math.round(scale * 100)}%`;
  if (dimensions.value !== label) dimensions.value = label;
}

function setLandscape(next) {
  isLandscape = next;
  portrait.setAttribute('aria-pressed', !next);
  landscape.setAttribute('aria-pressed', next);
  updatePreview();
}

portrait.addEventListener('click', () => setLandscape(false));
landscape.addEventListener('click', () => setLandscape(true));
device.addEventListener('change', updatePreview);
actualSize.addEventListener('change', updatePreview);
new ResizeObserver(updatePreview).observe(viewport);

updatePreview();
frame.src = './';
