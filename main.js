const root = document.documentElement;
const canvas = document.getElementById("ambient-canvas");
const ctx = canvas?.getContext("2d", { alpha: true });
const header = document.querySelector(".site-header");
const menuButton = document.getElementById("mobile-menu");
const navigation = document.getElementById("main-nav");
const copyButton = document.getElementById("copy-ip");
const copyLabel = document.getElementById("copy-label");
const serverAddress = document.querySelector("#server-address > span");

const SERVER_ADDRESS = "fra15.joinserver.xyz:25721";
const SERVER_STATUS_URL = "https://api.mcsrvstat.us/3/fra15.joinserver.xyz:25721";
const STATUS_UPDATE_INTERVAL = 30000;
const STATUS_REQUEST_TIMEOUT = 5000;
const FRAME_INTERVAL = 1000 / 60;
const GLOW_RADIUS = 300;
const OFFLINE_TEXT = "/dev/null";
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

let reducedMotion = motionQuery.matches;
let width = 0;
let height = 0;
let gridSpacing = 66;
let gridStep = 33;
let lastRender = 0;
let animationFrame = 0;
let resizeFrame = 0;
let headerFrame = 0;
let scrollAnimationFrame = 0;
let scrollAnimationActive = false;
let statusTimer = 0;
let statusTimeout = 0;
let statusRequestId = 0;
let statusRequestInProgress = false;
let statusController = null;
let copyResetTimer = 0;
let gridLines = [];
let staticLayer = null;

const mouse = {
  x: -10000,
  y: -10000,
  targetX: -10000,
  targetY: -10000,
  active: false,
  opacity: 0
};

function createGrid() {
  gridSpacing = width < 700 ? 58 : 66;
  gridStep = width < 700 ? 29 : 33;
  gridLines = [];

  const build = horizontal => {
    const outer = horizontal ? height : width;
    const inner = horizontal ? width : height;
    const count = Math.floor((inner + gridSpacing * 2) / gridStep) + 1;
    let index = 0;

    for (let coord = -gridSpacing; coord <= outer + gridSpacing; coord += gridSpacing) {
      const points = new Float32Array(count * 2);

      for (let n = 0; n < count; n++) {
        const along = -gridSpacing + n * gridStep;

        points[n * 2] = horizontal ? along : coord;
        points[n * 2 + 1] = horizontal ? coord : along;
      }

      gridLines.push({
        points,
        rendered: new Float32Array(points.length),
        strong: index % 4 === 0,
        horizontal,
        coord
      });

      index++;
    }
  };

  build(false);
  build(true);
}

function tracePath(context, region, strongOnly, mode) {
  const mouseX = mouse.x;
  const mouseY = mouse.y;
  const opacity = mouse.opacity;

  context.beginPath();

  for (const line of gridLines) {
    if (strongOnly && !line.strong) continue;

    const { points, rendered, horizontal, coord } = line;
    let from = 0;
    let to = points.length / 2 - 1;

    if (region) {
      const crossMin = horizontal ? region.top : region.left;
      const crossMax = horizontal ? region.bottom : region.right;

      if (coord < crossMin - 2 || coord > crossMax + 2) continue;

      const alongMin = horizontal ? region.left : region.top;
      const alongMax = horizontal ? region.right : region.bottom;

      from = Math.max(0, Math.floor((alongMin + gridSpacing) / gridStep) - 1);
      to = Math.min(to, Math.ceil((alongMax + gridSpacing) / gridStep) + 1);

      if (from > to) continue;
    }

    for (let n = from; n <= to; n++) {
      const i = n * 2;
      let drawX;
      let drawY;

      if (mode === 1) {
        const x = points[i];
        const y = points[i + 1];
        const dx = x - mouseX;
        const dy = y - mouseY;
        const distanceSquared = dx * dx + dy * dy;

        drawX = x;
        drawY = y;

        if (distanceSquared < 72900) {
          const distance = Math.sqrt(distanceSquared);
          const normalized = distance / 270;
          const falloff = 1 - normalized;
          const force = Math.sin(normalized * Math.PI * .85) * falloff * falloff * 19 * opacity;
          const direction = distance > .001 ? force / distance : 0;

          drawX += dx * direction;
          drawY += dy * direction;
        }

        rendered[i] = drawX;
        rendered[i + 1] = drawY;
      } else {
        const source = mode === 2 ? rendered : points;

        drawX = source[i];
        drawY = source[i + 1];
      }

      if (n === from) {
        context.moveTo(drawX, drawY);
      } else {
        context.lineTo(drawX, drawY);
      }
    }
  }
}

function buildStaticLayer() {
  if (!staticLayer) staticLayer = document.createElement("canvas");

  staticLayer.width = width;
  staticLayer.height = height;

  const layerCtx = staticLayer.getContext("2d");

  tracePath(layerCtx, null, false, 0);
  layerCtx.lineWidth = .8;
  layerCtx.strokeStyle = "rgba(167, 122, 255, .12)";
  layerCtx.stroke();

  tracePath(layerCtx, null, true, 0);
  layerCtx.lineWidth = .9;
  layerCtx.strokeStyle = "rgba(190, 155, 255, .19)";
  layerCtx.stroke();
}

function getRegion() {
  return {
    left: Math.max(0, Math.floor(mouse.x - GLOW_RADIUS)),
    top: Math.max(0, Math.floor(mouse.y - GLOW_RADIUS)),
    right: Math.min(width, Math.ceil(mouse.x + GLOW_RADIUS)),
    bottom: Math.min(height, Math.ceil(mouse.y + GLOW_RADIUS))
  };
}

function drawCursorGlow() {
  const opacity = mouse.opacity;
  const gradient = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, GLOW_RADIUS);

  gradient.addColorStop(0, `rgba(190, 155, 255, ${.105 * opacity})`);
  gradient.addColorStop(.28, `rgba(167, 122, 255, ${.065 * opacity})`);
  gradient.addColorStop(.62, `rgba(130, 80, 220, ${.022 * opacity})`);
  gradient.addColorStop(1, "rgba(100, 60, 180, 0)");

  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = gradient;
  ctx.fillRect(mouse.x - GLOW_RADIUS, mouse.y - GLOW_RADIUS, GLOW_RADIUS * 2, GLOW_RADIUS * 2);
  ctx.restore();
}

function drawFrame() {
  if (!ctx || !width || !height) return;

  ctx.clearRect(0, 0, width, height);

  if (staticLayer) ctx.drawImage(staticLayer, 0, 0);

  if (mouse.opacity < .005) return;

  const region = getRegion();
  const regionWidth = region.right - region.left;
  const regionHeight = region.bottom - region.top;

  if (regionWidth <= 0 || regionHeight <= 0) return;

  ctx.clearRect(region.left, region.top, regionWidth, regionHeight);

  ctx.save();
  ctx.beginPath();
  ctx.rect(region.left, region.top, regionWidth, regionHeight);
  ctx.clip();

  drawCursorGlow();

  tracePath(ctx, region, false, 1);
  ctx.lineWidth = .8;
  ctx.strokeStyle = "rgba(167, 122, 255, .12)";
  ctx.stroke();

  const radius = 285;
  const opacity = mouse.opacity;
  const gradient = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, radius);

  gradient.addColorStop(0, `rgba(235, 218, 255, ${.48 * opacity})`);
  gradient.addColorStop(.25, `rgba(205, 176, 255, ${.3 * opacity})`);
  gradient.addColorStop(.55, `rgba(167, 122, 255, ${.12 * opacity})`);
  gradient.addColorStop(1, "rgba(167, 122, 255, 0)");

  ctx.save();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = gradient;
  ctx.shadowColor = "rgba(190, 155, 255, .22)";
  ctx.shadowBlur = 4;
  ctx.stroke();
  ctx.restore();

  tracePath(ctx, region, true, 2);
  ctx.lineWidth = .9;
  ctx.strokeStyle = "rgba(190, 155, 255, .19)";
  ctx.stroke();

  ctx.restore();
}

function resizeCanvas() {
  if (!canvas || !ctx) return;

  width = window.innerWidth;
  height = window.innerHeight;

  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  createGrid();
  buildStaticLayer();
  drawFrame();
}

function render(time) {
  animationFrame = 0;

  if (document.hidden || reducedMotion) {
    lastRender = 0;
    return;
  }

  if (time - lastRender < FRAME_INTERVAL) {
    animationFrame = requestAnimationFrame(render);
    return;
  }

  const delta = lastRender ? Math.min(time - lastRender, 50) : FRAME_INTERVAL;
  const smoothing = 1 - Math.exp(-delta * .012);
  const targetOpacity = mouse.active ? 1 : 0;

  lastRender = time;

  mouse.x += (mouse.targetX - mouse.x) * smoothing;
  mouse.y += (mouse.targetY - mouse.y) * smoothing;
  mouse.opacity += (targetOpacity - mouse.opacity) * Math.min(1, delta * .0035);

  const isMoving =
    Math.abs(mouse.targetX - mouse.x) > .12 ||
    Math.abs(mouse.targetY - mouse.y) > .12;

  const isFading = Math.abs(mouse.opacity - targetOpacity) > .004;

  drawFrame();

  if (isMoving || isFading) {
    animationFrame = requestAnimationFrame(render);
    return;
  }

  mouse.x = mouse.active ? mouse.targetX : -10000;
  mouse.y = mouse.active ? mouse.targetY : -10000;
  mouse.opacity = targetOpacity;
  lastRender = 0;
  drawFrame();
}

function startAnimation() {
  if (!ctx || reducedMotion || document.hidden || animationFrame) return;

  lastRender = 0;
  animationFrame = requestAnimationFrame(render);
}

function stopAnimation() {
  if (animationFrame) {
    cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  }

  lastRender = 0;
}

function handlePointerMove(event) {
  if (event.pointerType === "touch" || reducedMotion) return;

  if (
    mouse.active &&
    Math.abs(event.clientX - mouse.targetX) < .5 &&
    Math.abs(event.clientY - mouse.targetY) < .5
  ) {
    return;
  }

  if (!mouse.active) {
    mouse.x = event.clientX;
    mouse.y = event.clientY;
  }

  mouse.targetX = event.clientX;
  mouse.targetY = event.clientY;
  mouse.active = true;

  startAnimation();
}

function handlePointerOut(event) {
  if (!event.relatedTarget) {
    mouse.active = false;
    startAnimation();
  }
}

function handleResize() {
  if (resizeFrame) return;

  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0;
    resizeCanvas();
  });
}

function updateHeader() {
  header?.classList.toggle("scrolled", window.scrollY > 30);
}

function handleScroll() {
  if (headerFrame) return;

  headerFrame = requestAnimationFrame(() => {
    headerFrame = 0;
    updateHeader();
  });
}

function stopScrollAnimation() {
  if (scrollAnimationFrame) {
    cancelAnimationFrame(scrollAnimationFrame);
    scrollAnimationFrame = 0;
  }

  if (scrollAnimationActive) {
    scrollAnimationActive = false;
    root.style.scrollBehavior = "";
    root.classList.remove("is-scrolling");
  }
}

function easeInOutQuint(progress) {
  return progress < .5
    ? 16 * progress ** 5
    : 1 - Math.pow(-2 * progress + 2, 5) / 2;
}

function animateScroll(target) {
  stopScrollAnimation();

  const start = window.scrollY;
  const distance = target - start;

  if (Math.abs(distance) < 1) return;

  if (reducedMotion) {
    window.scrollTo(0, target);
    updateHeader();
    return;
  }

  const duration = Math.min(1400, Math.max(650, Math.abs(distance) * .6));
  const startTime = performance.now();

  root.style.scrollBehavior = "auto";
  root.classList.add("is-scrolling");
  scrollAnimationActive = true;

  function step(now) {
    const progress = Math.min((now - startTime) / duration, 1);

    window.scrollTo(0, start + distance * easeInOutQuint(progress));

    if (progress < 1) {
      scrollAnimationFrame = requestAnimationFrame(step);
      return;
    }

    window.scrollTo(0, target);
    scrollAnimationFrame = 0;
    scrollAnimationActive = false;
    root.style.scrollBehavior = "";
    root.classList.remove("is-scrolling");
    updateHeader();
  }

  scrollAnimationFrame = requestAnimationFrame(step);
}

function getTargetPosition(target) {
  const headerHeight = header ? header.offsetHeight : 0;

  return target.getBoundingClientRect().top + window.scrollY - headerHeight;
}

function handleNavigation(event) {
  if (!(event.target instanceof Element)) return;

  const link = event.target.closest('a[href*="#"]');

  if (!link || event.defaultPrevented) return;

  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

  const url = new URL(link.href, window.location.href);

  if (
    url.origin !== window.location.origin ||
    url.pathname !== window.location.pathname ||
    url.search !== window.location.search ||
    !url.hash ||
    url.hash === "#"
  ) {
    return;
  }

  const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));

  if (!target) return;

  event.preventDefault();

  const maxScroll = root.scrollHeight - window.innerHeight;
  const destination = Math.max(0, Math.min(getTargetPosition(target), maxScroll));

  history.pushState(null, "", url.hash);
  animateScroll(destination);
}

function setStatus(elements, statusText, onlineText, isOnline) {
  const { status, dot, online } = elements;

  if (status.textContent !== statusText) status.textContent = statusText;
  if (online.textContent !== onlineText) online.textContent = onlineText;

  dot.classList.toggle("online", isOnline);
}

async function updateServerStatus() {
  const elements = {
    status: document.getElementById("server-status"),
    dot: document.getElementById("server-status-dot"),
    online: document.getElementById("server-online")
  };

  if (
    !elements.status ||
    !elements.dot ||
    !elements.online ||
    statusRequestInProgress ||
    document.hidden
  ) {
    return;
  }

  const requestId = ++statusRequestId;
  const controller = new AbortController();

  statusController = controller;
  statusRequestInProgress = true;
  statusTimeout = setTimeout(() => controller.abort(), STATUS_REQUEST_TIMEOUT);

  try {
    const response = await fetch(SERVER_STATUS_URL, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal
    });

    if (!response.ok) throw new Error("Status API unavailable");

    const data = await response.json();

    if (document.hidden || requestId !== statusRequestId) return;

    const isOnline = data.online === true;

    setStatus(
      elements,
      isOnline ? "Online" : OFFLINE_TEXT,
      isOnline ? String(data.players?.online ?? 0) : OFFLINE_TEXT,
      isOnline
    );
  } catch {
    if (!document.hidden && requestId === statusRequestId) {
      setStatus(elements, OFFLINE_TEXT, OFFLINE_TEXT, false);
    }
  } finally {
    clearTimeout(statusTimeout);

    if (requestId === statusRequestId) {
      statusController = null;
      statusRequestInProgress = false;
    }
  }
}

function scheduleStatusUpdate() {
  clearTimeout(statusTimer);

  if (document.hidden) return;

  statusTimer = setTimeout(startStatusMonitoring, STATUS_UPDATE_INTERVAL);
}

function startStatusMonitoring() {
  clearTimeout(statusTimer);

  if (document.hidden) return;

  updateServerStatus().finally(scheduleStatusUpdate);
}

function handleVisibilityChange() {
  if (document.hidden) {
    stopAnimation();
    clearTimeout(statusTimer);
    clearTimeout(statusTimeout);
    statusRequestId++;
    statusController?.abort();
    statusController = null;
    statusRequestInProgress = false;
    return;
  }

  drawFrame();
  startStatusMonitoring();
}

function handleMotionPreference(event) {
  reducedMotion = event.matches;

  if (!reducedMotion) return;

  stopAnimation();
  mouse.active = false;
  mouse.opacity = 0;
  mouse.x = -10000;
  mouse.y = -10000;
  drawFrame();
}

function closeMobileMenu() {
  navigation?.classList.remove("open");
  menuButton?.setAttribute("aria-expanded", "false");
}

async function copyServerAddress() {
  if (!serverAddress || !copyLabel) return;

  const ip = serverAddress.textContent.trim();

  clearTimeout(copyResetTimer);

  try {
    await navigator.clipboard.writeText(ip);
    copyLabel.textContent = "COPIED";
  } catch {
    const field = document.createElement("textarea");

    field.value = ip;
    field.setAttribute("readonly", "");
    field.style.cssText = "position:fixed;top:0;left:-9999px";

    document.body.appendChild(field);
    field.select();

    try {
      if (!document.execCommand("copy")) throw new Error("Copy command failed");

      copyLabel.textContent = "COPIED";
    } catch {
      copyLabel.textContent = "ERROR";
    }

    field.remove();
  }

  copyResetTimer = setTimeout(() => {
    copyLabel.textContent = "COPY IP";
  }, 1800);
}

if (ctx) {
  resizeCanvas();

  window.addEventListener("pointermove", handlePointerMove, { passive: true });
  window.addEventListener("pointerout", handlePointerOut, { passive: true });
  window.addEventListener("resize", handleResize, { passive: true });
}

window.addEventListener("scroll", handleScroll, { passive: true });
window.addEventListener("wheel", stopScrollAnimation, { passive: true });
window.addEventListener("touchstart", stopScrollAnimation, { passive: true });

window.addEventListener("keydown", event => {
  if (SCROLL_KEYS.has(event.key)) stopScrollAnimation();
});

window.addEventListener("popstate", () => {
  if (!location.hash) return;

  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));

  if (target) animateScroll(getTargetPosition(target));
});

document.addEventListener("mousedown", event => {
  if (event.button === 1 && !(event.target instanceof Element && event.target.closest("a"))) {
    event.preventDefault();
  }
});

document.addEventListener("click", handleNavigation);
document.addEventListener("visibilitychange", handleVisibilityChange);

menuButton?.addEventListener("click", () => {
  const isOpen = navigation?.classList.toggle("open") ?? false;

  menuButton.setAttribute("aria-expanded", String(isOpen));
});

navigation?.querySelectorAll("a").forEach(link => link.addEventListener("click", closeMobileMenu));
copyButton?.addEventListener("click", copyServerAddress);

if (typeof motionQuery.addEventListener === "function") {
  motionQuery.addEventListener("change", handleMotionPreference);
} else {
  motionQuery.addListener(handleMotionPreference);
}

if (serverAddress) serverAddress.textContent = SERVER_ADDRESS;

updateHeader();
startStatusMonitoring();
