const app = document.querySelector("#h5App");
const scenes = [...document.querySelectorAll(".scene")];
const dots = [...document.querySelectorAll(".progress-dots span")];
const soundToggle = document.querySelector("[data-sound-toggle]");

const audio = {
  bgm: new Audio("素材/音频与音效/111222.mp3"),
  click: new Audio("H5素材库/06_音频音效/sfx_xylophone_click.wav"),
  turn: new Audio("H5素材库/06_音频音效/sfx_short_transition_02.mp3"),
  pop: new Audio("H5素材库/06_音频音效/sfx_pop_tiny.mp3"),
  success: new Audio("素材/音频与音效/成功.mp3"),
  wash: new Audio("H5素材库/06_音频音效/sfx_washing-machine_loop.m4a")
};

let currentScene = 0;
let muted = false;
let bgmStarted = false;
let bgmPlayPending = false;
let audioUnlocked = false;
let transitioning = false;
let lastNextAt = 0;
let audioContext = null;

audio.bgm.loop = true;
audio.bgm.autoplay = true;
audio.wash.loop = true;
audio.bgm.volume = 0.32;
audio.click.volume = 0.45;
audio.turn.volume = 0.48;
audio.pop.volume = 0.45;
audio.success.volume = 0.58;
audio.wash.volume = 0.22;

const oneShotSounds = new Set(["click", "turn", "pop", "success"]);
const effectSounds = new Set(["click", "turn", "pop", "success", "wash"]);
const effectBuffers = new Map();
const activeLoopEffects = new Map();

Object.values(audio).forEach((item) => {
  item.preload = "auto";
  item.playsInline = true;
  item.setAttribute("playsinline", "true");
  item.setAttribute("webkit-playsinline", "true");
});
audio.bgm.setAttribute("autoplay", "true");

function primeAudio(item) {
  if (!item || item.readyState > 0) return;
  try {
    item.load();
  } catch (error) {
    // Some mobile webviews delay loading until a real tap. The next tap retries.
  }
}

function resetAudio(item) {
  try {
    item.currentTime = 0;
  } catch (error) {
    // Current time can be locked while the file is still loading on mobile.
  }
}

function getAudioContext() {
  if (audioContext) return audioContext;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  audioContext = new AudioContextClass();
  return audioContext;
}

function resumeEffectChannel() {
  const context = getAudioContext();
  if (!context) return Promise.resolve(null);
  if (context.state === "suspended") {
    return context.resume().then(() => context).catch(() => context);
  }
  return Promise.resolve(context);
}

function loadEffectBuffer(name) {
  if (!effectSounds.has(name) || !audio[name]) return Promise.resolve(null);
  if (effectBuffers.has(name)) return effectBuffers.get(name);
  const context = getAudioContext();
  if (!context) return Promise.resolve(null);
  const bufferPromise = fetch(audio[name].src)
    .then((response) => response.arrayBuffer())
    .then((data) => context.decodeAudioData(data))
    .catch(() => {
      effectBuffers.delete(name);
      return null;
    });
  effectBuffers.set(name, bufferPromise);
  return bufferPromise;
}

function warmEffectChannel() {
  if (!audioUnlocked) return;
  resumeEffectChannel();
  ["click", "turn", "pop", "success"].forEach(loadEffectBuffer);
}

function playEffect(name, { loop = false } = {}) {
  if (muted || !effectSounds.has(name)) return;
  resumeEffectChannel()
    .then((context) => {
      if (!context) return null;
      return loadEffectBuffer(name).then((buffer) => ({ context, buffer }));
    })
    .then((result) => {
      if (!result || !result.buffer || muted) return;
      const { context, buffer } = result;
      if (loop && activeLoopEffects.has(name)) return;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.loop = loop;
      gain.gain.value = audio[name].volume;
      source.connect(gain);
      gain.connect(context.destination);
      source.start(0);
      if (loop) {
        activeLoopEffects.set(name, { source, gain });
      }
    })
    .catch(() => {});
}

function stopEffectLoop(name) {
  const active = activeLoopEffects.get(name);
  if (!active) return false;
  activeLoopEffects.delete(name);
  try {
    active.source.stop(0);
  } catch (error) {
    // The loop may already have stopped on some mobile browsers.
  }
  active.source.disconnect();
  active.gain.disconnect();
  return true;
}

function updateSoundToggle() {
  const isPlaying = !muted && bgmStarted && !audio.bgm.paused;
  soundToggle.classList.toggle("is-muted", muted);
  soundToggle.classList.toggle("is-playing", isPlaying);
  soundToggle.classList.toggle("is-waiting", !muted && !isPlaying);
  soundToggle.setAttribute("aria-pressed", String(isPlaying));
  soundToggle.setAttribute("aria-label", isPlaying ? "关闭音乐" : "开启音乐");
}

function startBgm() {
  if (muted || bgmPlayPending) return;
  primeAudio(audio.bgm);
  if (!audio.bgm.paused && !audio.bgm.ended) {
    bgmStarted = true;
    updateSoundToggle();
    return;
  }
  audio.bgm.muted = false;
  bgmPlayPending = true;
  const playPromise = audio.bgm.play();
  if (!playPromise || typeof playPromise.then !== "function") {
    bgmStarted = true;
    bgmPlayPending = false;
    updateSoundToggle();
    return;
  }
  playPromise
    .then(() => {
      bgmStarted = true;
      bgmPlayPending = false;
      updateSoundToggle();
    })
    .catch(() => {
      bgmStarted = false;
      bgmPlayPending = false;
      updateSoundToggle();
    });
}

function unlockAudio() {
  if (muted) return;
  audioUnlocked = true;
  Object.values(audio).forEach((item) => {
    item.muted = false;
  });
  primeAudio(audio.bgm);
  warmEffectChannel();
  startBgm();
}

function playSound(name) {
  if (muted || !audio[name]) return;
  if (oneShotSounds.has(name)) {
    playEffect(name);
    return;
  }
  resetAudio(audio[name]);
  audio[name].play().catch(() => {});
}

function startLoopSound(name) {
  if (muted || !audio[name]) return;
  if (effectSounds.has(name)) {
    playEffect(name, { loop: true });
    return;
  }
  audio[name].loop = true;
  primeAudio(audio[name]);
  if (!audio[name].paused && !audio[name].ended) return;
  audio[name].play().catch(() => {});
}

function stopLoopSound(name) {
  if (!audio[name] || audio[name] === audio.bgm) return;
  if (stopEffectLoop(name)) return;
  audio[name].pause();
  resetAudio(audio[name]);
}

function stopAllEffects() {
  ["click", "turn", "pop", "success", "wash"].forEach(stopLoopSound);
}

function setMuted(nextMuted) {
  muted = nextMuted;
  Object.values(audio).forEach((item) => {
    item.muted = muted;
  });
  if (muted) {
    stopAllEffects();
    audio.bgm.pause();
  } else {
    unlockAudio();
  }
  updateSoundToggle();
}

function updateDots() {
  dots.forEach((dot, index) => dot.classList.toggle("active", index === currentScene));
}

function goTo(index) {
  if (index < 0 || index >= scenes.length || index === currentScene || transitioning) return;
  transitioning = true;
  const outgoing = scenes[currentScene];
  const incoming = scenes[index];
  outgoing.classList.add("leaving");
  incoming.classList.add("active");
  currentScene = index;
  updateDots();
  playSound("turn");
  setTimeout(() => {
    outgoing.classList.remove("active", "leaving");
    transitioning = false;
  }, 500);
}

function completeScene(scene, soundName = "pop") {
  scene.classList.add("completed");
  playSound(soundName);
}

function makeRipple(event) {
  const rect = app.getBoundingClientRect();
  const ripple = document.createElement("i");
  ripple.className = "ripple";
  ripple.style.left = `${event.clientX - rect.left}px`;
  ripple.style.top = `${event.clientY - rect.top}px`;
  app.appendChild(ripple);
  ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
}

document.addEventListener(
  "pointerdown",
  (event) => {
    unlockAudio();
    if (event.target.closest("button, input, [data-drag-item], [data-clean-product]")) return;
    makeRipple(event);
  },
  { passive: true }
);

document.addEventListener(
  "touchstart",
  () => {
    unlockAudio();
  },
  { passive: true }
);

function handleNextButton(event) {
  const now = Date.now();
  if (now - lastNextAt < 420) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  lastNextAt = now;
  event.preventDefault();
  event.stopPropagation();
  unlockAudio();
  goTo(currentScene + 1);
}

document.querySelectorAll("[data-next]").forEach((button) => {
  button.addEventListener("pointerup", handleNextButton);
  button.addEventListener("touchend", handleNextButton, { passive: false });
  button.addEventListener("click", (event) => {
    if (Date.now() - lastNextAt < 420) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    event.stopPropagation();
    handleNextButton(event);
  });
});

soundToggle.addEventListener("click", (event) => {
  event.stopPropagation();
  if (!muted && !bgmStarted) {
    unlockAudio();
    return;
  }
  setMuted(!muted);
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && bgmStarted && !muted) startBgm();
});

window.addEventListener("pageshow", () => {
  if (!muted) startBgm();
});

window.addEventListener("load", () => {
  if (!muted) startBgm();
});

document.querySelector("[data-restart]").addEventListener("click", () => {
  playSound("click");
  window.location.reload();
});

function setupWipeScene() {
  const scene = document.querySelector(".scene-stain");
  const zone = document.querySelector("[data-wipe-zone]");
  const stains = [...zone.querySelectorAll(".stain")];
  const product = zone.querySelector("[data-clean-product]");
  const cleanMap = new Map(stains.map((stain) => [stain, 0]));
  const cleanTarget = 150;

  function finishIfClean(allClean) {
    if (!allClean || scene.classList.contains("completed")) return;
    if (product) product.classList.remove("dragging");
    stopLoopSound("wash");
    completeScene(scene);
  }

  function fadeStain(stain, amount) {
    const nextValue = cleanMap.get(stain) + amount;
    cleanMap.set(stain, nextValue);
    stain.style.opacity = Math.max(0, 1 - nextValue / cleanTarget);
    stain.style.transform = `scale(${Math.max(0.72, 1 - nextValue / 240)}) rotate(${nextValue / 7}deg)`;
    if (nextValue >= cleanTarget) stain.classList.add("cleaned");
  }

  function wipeAtPoint(pointX, pointY, radius = 34, amount = 8) {
    if (scene.classList.contains("completed")) return;
    let allClean = true;
    stains.forEach((stain) => {
      const rect = stain.getBoundingClientRect();
      const inside =
        pointX >= rect.left - radius &&
        pointX <= rect.right + radius &&
        pointY >= rect.top - radius &&
        pointY <= rect.bottom + radius;
      if (inside && !stain.classList.contains("cleaned")) {
        fadeStain(stain, amount);
      }
      if (!stain.classList.contains("cleaned")) allClean = false;
    });
    finishIfClean(allClean);
  }

  if (!product) return;

  let startX = 0;
  let startY = 0;
  let draggingProduct = false;

  function cleanFromProduct() {
    const rect = product.getBoundingClientRect();
    wipeAtPoint(rect.left + rect.width / 2, rect.top + rect.height * 0.5, 46, 4);
  }

  product.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    unlockAudio();
    draggingProduct = true;
    startX = event.clientX;
    startY = event.clientY;
    product.setPointerCapture(event.pointerId);
    product.classList.add("dragging");
    playSound("click");
    startLoopSound("wash");
    cleanFromProduct();
  });

  product.addEventListener("pointermove", (event) => {
    if (!draggingProduct) return;
    const moveX = event.clientX - startX;
    const moveY = event.clientY - startY;
    product.style.transform = `translate(${moveX}px, ${moveY}px) rotate(-10deg) scale(1.04)`;
    wipeAtPoint(event.clientX, event.clientY, 54, 5);
    cleanFromProduct();
  });

  function releaseProduct(event) {
    draggingProduct = false;
    product.classList.remove("dragging");
    stopLoopSound("wash");
    if (product.hasPointerCapture(event.pointerId)) product.releasePointerCapture(event.pointerId);
    if (!scene.classList.contains("completed")) {
      product.style.transform = "";
    }
  }

  product.addEventListener("pointerup", releaseProduct);
  product.addEventListener("pointercancel", releaseProduct);
}

function setupDragScene() {
  const scene = document.querySelector(".scene-color");
  const dropZone = document.querySelector("[data-drop-zone]");
  const items = [...document.querySelectorAll("[data-drag-item]")];
  const sorted = new Set();

  function itemIsInDrop(event, item) {
    const drop = dropZone.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const itemCenterX = itemRect.left + itemRect.width / 2;
    const itemCenterY = itemRect.top + itemRect.height / 2;
    const pointerInside =
      event.clientX >= drop.left &&
      event.clientX <= drop.right &&
      event.clientY >= drop.top &&
      event.clientY <= drop.bottom;
    const itemInside =
      itemCenterX >= drop.left &&
      itemCenterX <= drop.right &&
      itemCenterY >= drop.top &&
      itemCenterY <= drop.bottom;
    return pointerInside || itemInside;
  }

  function sortItem(item) {
    if (sorted.has(item)) return;
    item.style.transition = "";
    item.style.zIndex = "";
    item.style.transform = "";
    item.classList.add("sorted");
    sorted.add(item);
    playSound("pop");
    if (sorted.size === items.length) completeScene(scene);
  }

  items.forEach((item) => {
    let startX = 0;
    let startY = 0;
    let dragging = false;
    let moved = false;

    item.addEventListener("pointerdown", (event) => {
      unlockAudio();
      dragging = true;
      moved = false;
      startX = event.clientX;
      startY = event.clientY;
      item.setPointerCapture(event.pointerId);
      item.style.transition = "none";
      item.style.zIndex = 9;
      playSound("click");
    });

    item.addEventListener("pointermove", (event) => {
      if (!dragging) return;
      const moveX = event.clientX - startX;
      const moveY = event.clientY - startY;
      if (Math.abs(moveX) + Math.abs(moveY) > 12) moved = true;
      item.style.transform = `translate(${moveX}px, ${moveY}px)`;
      if (itemIsInDrop(event, item)) {
        dragging = false;
        if (item.hasPointerCapture(event.pointerId)) item.releasePointerCapture(event.pointerId);
        sortItem(item);
      }
    });

    item.addEventListener("pointerup", (event) => {
      if (sorted.has(item)) return;
      dragging = false;
      item.style.transition = "";
      item.style.zIndex = "";
      if (item.hasPointerCapture(event.pointerId)) item.releasePointerCapture(event.pointerId);
      if (itemIsInDrop(event, item)) {
        sortItem(item);
      } else {
        item.style.transform = "";
      }
    });

    item.addEventListener("click", () => {
      if (!moved) playSound("click");
    });
  });
}

function setupRubScene() {
  const scene = document.querySelector(".scene-odor");
  const zone = document.querySelector("[data-rub-zone]");
  let active = false;
  let lastX = 0;
  let distance = 0;

  zone.addEventListener("pointerdown", (event) => {
    unlockAudio();
    active = true;
    lastX = event.clientX;
    zone.setPointerCapture(event.pointerId);
    playSound("click");
    startLoopSound("wash");
  });

  zone.addEventListener("pointermove", (event) => {
    if (!active || scene.classList.contains("completed")) return;
    distance += Math.abs(event.clientX - lastX);
    lastX = event.clientX;
    zone.style.setProperty("--rub", Math.min(distance / 420, 1));
    if (distance > 420) {
      stopLoopSound("wash");
      completeScene(scene);
    }
  });

  zone.addEventListener("pointerup", (event) => {
    active = false;
    stopLoopSound("wash");
    if (zone.hasPointerCapture(event.pointerId)) zone.releasePointerCapture(event.pointerId);
  });
  zone.addEventListener("pointercancel", (event) => {
    active = false;
    stopLoopSound("wash");
    if (zone.hasPointerCapture(event.pointerId)) zone.releasePointerCapture(event.pointerId);
  });
}

function setupGardenScene() {
  const scene = document.querySelector(".scene-garden");
  const card = document.querySelector("[data-fragrance-card]");
  const progress = document.querySelector("[data-garden-progress]");
  const plants = [...document.querySelectorAll("[data-plant]")];
  const picked = new Set();

  plants.forEach((plant) => {
    plant.addEventListener("click", () => {
      unlockAudio();
      if (picked.has(plant)) {
        playSound("click");
        return;
      }
      plant.classList.add("active");
      picked.add(plant);
      card.textContent = plant.dataset.plant;
      if (progress) progress.textContent = `${picked.size}/4 香气`;
      if (picked.size >= 4) {
        card.textContent = "哇，超能出现啦！";
        completeScene(scene, "success");
      } else {
        playSound("pop");
      }
    });
  });
}

function setupDiaryCard() {
  const scene = document.querySelector(".scene-card");
  const card = document.querySelector("[data-diary-card]");
  const button = document.querySelector("[data-generate-card]");

  button.addEventListener("click", () => {
    if (scene.classList.contains("completed")) return;
    scene.classList.add("card-revealing");
    playSound("click");
    setTimeout(() => {
      card.classList.add("generated");
      scene.classList.add("card-generated");
      completeScene(scene);
    }, 520);
  });
}

function setupFinalProduct() {
  const button = document.querySelector("[data-learn-product]");
  const popover = document.querySelector("[data-product-popover]");
  if (!button || !popover) return;

  button.addEventListener("click", () => {
    playSound("pop");
    popover.classList.toggle("active");
  });
}

setupWipeScene();
setupDragScene();
setupRubScene();
setupGardenScene();
setupDiaryCard();
setupFinalProduct();
updateDots();
updateSoundToggle();
startBgm();
