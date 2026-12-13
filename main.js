const header = document.querySelector(".site-header");
const menuButton = document.getElementById("mobile-menu");
const navigation = document.getElementById("main-nav");
const copyButton = document.getElementById("copy-ip");
const copyLabel = document.getElementById("copy-label");

const SERVER_ADDRESS = "floranight.vanilla.men";
const SERVER_STATUS_URL = "https://api.mcsrvstat.us/3/fra15.joinserver.xyz:25721";
const STATUS_UPDATE_INTERVAL = 30000;
const STATUS_REQUEST_TIMEOUT = 5000;
const OFFLINE_TEXT = "/dev/null";
const STOP_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"];

const statusElements = {
  text: document.getElementById("server-status"),
  dot: document.getElementById("server-status-dot"),
  online: document.getElementById("server-online"),
  secondaryText: document.getElementById("server-status-secondary"),
  secondaryDot: document.getElementById("server-status-dot-secondary")
};

let statusTimer = 0;
let statusBusy = false;
let copyTimer = 0;
let animationFrame = 0;

function getTargetY(target) {
  const offset = target.id === "home" ? 0 : (header?.offsetHeight ?? 0) + 24;
  const maxY = document.documentElement.scrollHeight - window.innerHeight;
  const y = target.getBoundingClientRect().top + window.scrollY - offset;
  return Math.max(0, Math.min(maxY, y));
}

function stopScroll() {
  cancelAnimationFrame(animationFrame);
  animationFrame = 0;
  STOP_EVENTS.forEach(type => window.removeEventListener(type, stopScroll));
}

function smoothScrollTo(target) {
  stopScroll();

  const startY = window.scrollY;
  const distance = getTargetY(target) - startY;
  if (Math.abs(distance) < 1) return;

  const duration = Math.min(1400, 500 + Math.sqrt(Math.abs(distance)) * 10);
  let startTime;

  STOP_EVENTS.forEach(type => window.addEventListener(type, stopScroll, { passive: true }));

  function step(time) {
    startTime ??= time;
    const t = Math.min(1, (time - startTime) / duration);
    const eased = t * t * t * (t * (t * 6 - 15) + 10);

    window.scrollTo(0, startY + distance * eased);

    if (t < 1) {
      animationFrame = requestAnimationFrame(step);
    } else {
      stopScroll();
    }
  }

  animationFrame = requestAnimationFrame(step);
}

function closeMobileMenu() {
  navigation?.classList.remove("open");
  menuButton?.setAttribute("aria-expanded", "false");
}

function watchHeader() {
  const marker = document.createElement("div");
  marker.style.cssText = "position:absolute;top:0;left:0;width:1px;height:21px;pointer-events:none";
  document.body.prepend(marker);

  new IntersectionObserver(([entry]) => {
    header?.classList.toggle("scrolled", !entry.isIntersecting);
  }).observe(marker);
}

function handleNavigation(event) {
  if (event.ctrlKey || event.metaKey || event.shiftKey) return;

  const link = event.target.closest('a[href^="#"]');
  const target = link && document.getElementById(link.getAttribute("href").slice(1));
  if (!target) return;

  event.preventDefault();
  closeMobileMenu();
  smoothScrollTo(target);
}

function setStatus(isOnline, players) {
  const { text, dot, online, secondaryText, secondaryDot } = statusElements;

  if (text) text.textContent = isOnline ? "Online" : OFFLINE_TEXT;
  if (online) online.textContent = isOnline ? String(players) : OFFLINE_TEXT;
  if (secondaryText) secondaryText.textContent = isOnline ? "Server is online" : OFFLINE_TEXT;

  dot?.classList.toggle("online", isOnline);
  secondaryDot?.classList.toggle("online", isOnline);
}

async function updateServerStatus() {
  clearTimeout(statusTimer);
  if (document.hidden || statusBusy) return;

  statusBusy = true;

  try {
    const response = await fetch(SERVER_STATUS_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(STATUS_REQUEST_TIMEOUT)
    });
    if (!response.ok) throw new Error("Status API unavailable");

    const data = await response.json();
    setStatus(data.online === true, data.players?.online ?? 0);
  } catch {
    setStatus(false, 0);
  } finally {
    statusBusy = false;
    if (!document.hidden) {
      statusTimer = setTimeout(updateServerStatus, STATUS_UPDATE_INTERVAL);
    }
  }
}

async function copyServerAddress() {
  if (!copyLabel) return;
  clearTimeout(copyTimer);

  try {
    await navigator.clipboard.writeText(SERVER_ADDRESS);
    copyLabel.textContent = "COPIED";
  } catch {
    const field = document.createElement("textarea");
    field.value = SERVER_ADDRESS;
    field.style.position = "fixed";
    field.style.left = "-9999px";
    document.body.appendChild(field);
    field.select();
    copyLabel.textContent = document.execCommand("copy") ? "COPIED" : "ERROR";
    field.remove();
  }

  copyTimer = setTimeout(() => (copyLabel.textContent = "COPY IP"), 1800);
}

menuButton?.addEventListener("click", () => {
  const isOpen = navigation?.classList.toggle("open") ?? false;
  menuButton.setAttribute("aria-expanded", String(isOpen));
});

document.addEventListener("click", handleNavigation);
document.addEventListener("visibilitychange", updateServerStatus);
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeMobileMenu();
});

window.matchMedia("(min-width: 801px)").addEventListener("change", closeMobileMenu);

window.addEventListener("load", () => {
  if (location.hash) {
    history.replaceState(null, "", location.pathname + location.search);
  }
});

copyButton?.addEventListener("click", copyServerAddress);

document.querySelectorAll(".server-address, .overview-detail-wide strong").forEach(element => {
  element.textContent = SERVER_ADDRESS;
});

watchHeader();
updateServerStatus();