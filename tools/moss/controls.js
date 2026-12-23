// Translate independent touch pointers to the same input edges as the desktop client.
const canvas = document.querySelector('#game');
const bar = document.querySelector('#bar');
const stick = document.querySelector('#stick');
const held = new Map();
let moveId, look;
const playing = () => canvas.dataset.mode === 'play';

// Loading a large world may outlast the browser's transient user activation.
// Reserve the first click for the existing click-to-lock handler.
function syncLock() {
  canvas.toggleAttribute('data-unlocked', document.pointerLockElement !== canvas);
}
syncLock();
document.addEventListener('pointerlockchange', syncLock);
document.addEventListener('pointerlockerror', syncLock);
canvas.addEventListener('mousedown', e => {
  if (playing() && !document.pointerLockElement && !canvas.hasAttribute('data-touch'))
    e.stopImmediatePropagation();
}, true);

if (matchMedia('(pointer:coarse)').matches) canvas.dataset.touch = '';
document.addEventListener('pointerdown', event => {
  if (event.pointerType === 'touch') {
    canvas.dataset.touch = '';
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (event.pointerType === 'mouse' && event.target === canvas && !playing()) {
    delete canvas.dataset.touch;
  }
}, true);

function signal(code, down) {
  if (code === 'break' || code === 'place') {
    canvas.dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup',
      {bubbles:true, button:code === 'break' ? 0 : 2}));
  } else {
    document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {code, key:code}));
  }
}

for (const [i, name] of ['Stone','Dirt','Grass','Sand','Wood','Leaf','Glass','Water','Brick'].entries()) {
  const button = document.createElement('button');
  const swatch = document.createElement('i');
  swatch.style.background = ['#899391','#965e40','#66a346','#e2c88e','#ab7a46','#387541','#b4e5e6','#4184bf','#ae7361'][i];
  button.append(swatch, name);
  button.onclick = () => {
    signal('Digit' + (i+1), true);
    signal('Digit' + (i+1), false);
  };
  bar.append(button);
}

const directions = new Set();
function steer(x,y) {
  const length = Math.hypot(x,y);
  const scale = Math.min(1, stick.clientWidth * 0.32 / (length || 1));
  stick.firstElementChild.style.transform = 'translate(' + x*scale + 'px,' + y*scale + 'px)';
  for (const [code, axis] of [['KeyW',-y],['KeyS',y],['KeyA',-x],['KeyD',x]]) {
    const active = axis > Math.max(10, length*0.38);
    if (active === directions.has(code)) continue;
    if (active) directions.add(code);
    else directions.delete(code);
    signal(code, active);
  }
}
function drive(event) {
  const rect = stick.getBoundingClientRect();
  steer(event.clientX - rect.left - rect.width/2,event.clientY - rect.top - rect.height/2);
}
document.addEventListener('pointerdown', e => {
  if (!playing() || !canvas.hasAttribute('data-touch') || bar.contains(e.target)) return;
  const button = e.target.closest('[data-code]');
  if (button) {
    if (button.classList.contains('held')) return;
    held.set(e.pointerId,button);
    button.classList.add('held');
    signal(button.dataset.code,true);
  } else if (stick.contains(e.target) && moveId === undefined) {
    moveId = e.pointerId;
    drive(e);
  } else if (e.target === canvas && !look) {
    look = e;
  } else return;
  e.preventDefault();
  e.target.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => {
  if (e.pointerId === moveId) drive(e);
  if (look?.pointerId === e.pointerId) {
    document.dispatchEvent(new MouseEvent('mousemove', {
      movementX: Math.round((e.clientX-look.clientX)*2.6),
      movementY: Math.round((e.clientY-look.clientY)*2.6)
    }));
    look = e;
  }
});
function release(id) {
  if (id === moveId) { moveId = undefined; steer(0,0); }
  if (id === look?.pointerId) look = undefined;
  const button = held.get(id);
  if (button) {
    button.classList.remove('held');
    signal(button.dataset.code,false);
    held.delete(id);
  }
}
function reset() {
  if (moveId !== undefined) release(moveId);
  look = undefined;
  for (const id of held.keys()) release(id);
}
for (const event of ['pointerup','pointercancel','lostpointercapture'])
  document.addEventListener(event,e => release(e.pointerId));
window.addEventListener('blur',reset);
window.addEventListener('resize',reset);
document.addEventListener('visibilitychange',reset);
document.addEventListener('contextmenu',e => {if (playing()) e.preventDefault();});

new MutationObserver(changes => {
  for (const change of changes) {
    if (change.attributeName === 'data-mode') {
      reset();
      window.scrollTo(0,0);
    }
    if (change.attributeName === 'data-count')
      canvas.style.setProperty('--lobby',(620 + Number(canvas.dataset.count)*44)+'px');
    if (change.attributeName === 'data-slot') {
      const active = Number(canvas.dataset.slot);
      Array.from(bar.children).forEach((el,i) => el.setAttribute('aria-pressed',String(i===active)));
      if (bar.clientWidth) bar.scrollLeft = bar.children[active].offsetLeft - bar.clientWidth/2;
    }
  }
}).observe(canvas,{attributes:true,attributeFilter:['data-mode','data-count','data-slot']});

// Native fields allow mobile keyboards, selection and composition. The canvas
// supplies layout coordinates so a scrolled or resized lobby stays aligned.
const fields = new Map();
window.neaField = (seed, value, x, y, width) => {
  let input = fields.get(seed);
  if (!width) {
    if (input) input.hidden = true;
    return value;
  }
  if (!input) {
    input = document.createElement('input');
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = seed ? 20 : 32;
    input.inputMode = seed ? 'numeric' : 'text';
    input.placeholder = seed ? 'Random' : 'Player';
    input.setAttribute('aria-label', seed ? 'World seed' : 'Nickname');
    input.value = value;
    input.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Enter' || event.key === 'Escape') input.blur();
    };
    input.onkeyup = event => event.stopPropagation();
    document.body.append(input);
    fields.set(seed,input);
  }
  if (input.hidden) {
    input.value = value;
    input.hidden = false;
  }
  const layout = 'left:' + x + 'px;top:' + y + 'px;width:' + width + 'px';
  if (input.getAttribute('style') !== layout) input.setAttribute('style', layout);
  return input.value;
};
