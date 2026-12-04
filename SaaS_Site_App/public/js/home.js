(function () {
  "use strict";

  const showcase = document.querySelector(".showcase");
  if (!showcase) return;
  const slides = [...showcase.querySelectorAll(".showcase-slide")];
  const indicators = [...showcase.querySelectorAll(".showcase-progress span")];
  const controls = showcase.querySelector(".showcase-controls");
  const toggle = showcase.querySelector(".showcase-play");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const fadeMs = 1150;
  const animateEcg = setupEcg(document.querySelector(".home-ecg"));

  let index = 0;
  let timer;
  let dueAt;
  let remaining = Number(slides[0].dataset.duration);
  let paused = motion.matches;

  const videoFor = (slide) => slide.querySelector(".showcase-orbit");

  function setupEcg(canvas) {
    const pen = canvas?.getContext("2d");
    if (!pen) return () => {};

    const pulse = [
      [0,0], [.17,0], [.22,.02], [.26,.14], [.31,.19], [.36,.03], [.42,0],
      [.46,-.12], [.49,.12], [.53,1], [.56,-.42], [.61,.04], [.65,0],
      [.7,.03], [.76,.25], [.81,.28], [.86,.08], [.92,0], [1,0]
    ];
    let width, height;
    let frame;
    let timestamp;
    let phase = 0;

    function draw() {
      const length = Math.min(370, Math.max(215, width * .27));
      const baseline = Math.round(height * .65);
      const amplitude = Math.min(63, height * .086);
      const offset = phase % length;
      pen.clearRect(0, 0, width, height);
      pen.beginPath();
      pen.moveTo(-offset, baseline);
      for (let start = -offset; start < width; start += length) {
        for (const [part, value] of pulse) pen.lineTo(start + part * length, baseline - value * amplitude);
      }

      const sweep = (phase % (width * 1.6)) / (width * 1.6);
      const light = pen.createLinearGradient(0, 0, width, 0);
      for (let index = 0; index <= 10; index++) {
        const point = index / 10;
        const distance = Math.abs(point - sweep);
        const peak = Math.max(0, 1 - Math.min(distance, 1 - distance) * 4);
        light.addColorStop(point, `rgba(32, 215, 246, ${.105 + .29 * peak})`);
      }
      pen.strokeStyle = light;
      pen.lineWidth = 1.45;
      pen.lineJoin = "round";
      pen.shadowColor = "rgba(32, 215, 246, .48)";
      pen.shadowBlur = 9;
      pen.stroke();
    }

    function resize() {
      width = Math.max(canvas.clientWidth, 1);
      height = Math.max(canvas.clientHeight, 1);
      const scale = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      draw();
    }

    function tick(now) {
      if (timestamp === undefined) timestamp = now;
      const elapsed = now - timestamp;
      if (elapsed >= 32) {
        phase += elapsed * .061;
        timestamp = now;
        draw();
      }
      frame = window.requestAnimationFrame(tick);
    }

    window.addEventListener("resize", resize);
    resize();

    return (animate) => {
      if (animate && frame === undefined) {
        frame = window.requestAnimationFrame(tick);
      } else if (!animate && frame !== undefined) {
        window.cancelAnimationFrame(frame);
        frame = undefined;
        timestamp = undefined;
      }
    };
  }

  for (const video of showcase.querySelectorAll(".showcase-orbit")) {
    video.addEventListener("playing", () => video.classList.add("is-playing"));
    video.addEventListener("error", () => video.classList.remove("is-playing"));
  }

  function updateVideo(slide, play) {
    const video = videoFor(slide);
    if (!video) return;
    if (!play) {
      video.pause();
      return;
    }
    if (!video.src) video.src = video.dataset.src;
    video.play().catch(() => {});
  }

  function nextSlide() {
    timer = undefined;
    const previous = slides[index];
    index = (index + 1) % slides.length;
    const current = slides[index];

    previous.classList.add("is-leaving");
    previous.classList.remove("is-current");
    previous.setAttribute("aria-hidden", "true");
    current.classList.add("is-current", "is-entering");
    current.removeAttribute("aria-hidden");
    indicators.forEach((indicator, n) => indicator.classList.toggle("is-current", n === index));

    window.setTimeout(() => {
      previous.classList.remove("is-leaving");
      current.classList.remove("is-entering");
      const video = videoFor(previous);
      if (video) {
        video.pause();
        if (video.readyState > 0) video.currentTime = 0;
        video.classList.remove("is-playing");
      }
    }, motion.matches ? 0 : fadeMs);

    remaining = Number(current.dataset.duration);
    synchronize();
  }

  function synchronize() {
    const running = !paused && !document.hidden;
    animateEcg(running && !motion.matches);
    showcase.classList.toggle("is-paused", !running);
    if (!running && timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
      remaining = Math.max(0, dueAt - performance.now());
    } else if (running && timer === undefined) {
      dueAt = performance.now() + remaining;
      timer = window.setTimeout(nextSlide, remaining);
    }
    updateVideo(slides[index], running);
  }

  function renderToggle() {
    const label = paused ? "Reproduzir apresentação" : "Pausar apresentação";
    toggle.dataset.paused = String(paused);
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }

  toggle.addEventListener("click", () => {
    paused = !paused;
    renderToggle();
    synchronize();
  });
  motion.addEventListener("change", () => {
    paused = motion.matches;
    renderToggle();
    synchronize();
  });
  document.addEventListener("visibilitychange", synchronize);
  controls.hidden = false;
  renderToggle();
  synchronize();
})();
