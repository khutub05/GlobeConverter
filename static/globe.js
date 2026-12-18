async function createCurrencyGlobe() {
  const THREE = await import("https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js");
  const canvas = document.querySelector("#world-scene");
  const hero = document.querySelector(".experience-hero");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
  camera.position.set(0, 0, 9.5);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;

  scene.add(new THREE.HemisphereLight(0xbdeee4, 0x10262e, 2.1));
  const keyLight = new THREE.PointLight(0x71e5d7, 24, 18);
  keyLight.position.set(1.7, 3.2, 4.5);
  scene.add(keyLight);
  const warmLight = new THREE.PointLight(0xff9a73, 15, 14);
  warmLight.position.set(-3.8, -1.6, 2.4);
  scene.add(warmLight);

  const world = new THREE.Group();
  world.position.set(2.3, 0.1, 0);
  scene.add(world);

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(1.72, 48, 36),
    new THREE.MeshPhysicalMaterial({
      color: 0x1b5760,
      emissive: 0x0d3036,
      emissiveIntensity: 0.6,
      metalness: 0.25,
      roughness: 0.29,
      transparent: true,
      opacity: 0.62,
      clearcoat: 0.92,
      clearcoatRoughness: 0.2,
    }),
  );
  world.add(core);

  const wire = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.76, 2),
    new THREE.MeshBasicMaterial({ color: 0x8be8d5, wireframe: true, transparent: true, opacity: 0.16 }),
  );
  world.add(wire);

  const pointPositions = [];
  let seed = 97;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let index = 0; index < 620; index += 1) {
    const vertical = 2 * random() - 1;
    const angle = random() * Math.PI * 2;
    const radius = 1.76 + random() * 0.018;
    const horizontal = Math.sqrt(1 - vertical * vertical);
    pointPositions.push(
      radius * horizontal * Math.cos(angle),
      radius * vertical,
      radius * horizontal * Math.sin(angle),
    );
  }
  const pointGeometry = new THREE.BufferGeometry();
  pointGeometry.setAttribute("position", new THREE.Float32BufferAttribute(pointPositions, 3));
  const points = new THREE.Points(
    pointGeometry,
    new THREE.PointsMaterial({ color: 0xb9f9e8, size: 0.025, transparent: true, opacity: 0.78, sizeAttenuation: true }),
  );
  world.add(points);

  const rings = [
    { radius: 2.16, color: 0x55d7d0, x: 1.13, y: 0.18, z: 0.25, opacity: 0.78 },
    { radius: 2.44, color: 0xff9a73, x: 0.44, y: 1.12, z: -0.32, opacity: 0.61 },
    { radius: 2.73, color: 0xb7a7ff, x: 1.43, y: -0.36, z: 0.49, opacity: 0.53 },
  ];
  const orbitGroup = new THREE.Group();
  world.add(orbitGroup);
  for (const ring of rings) {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(ring.radius, 0.009, 8, 180),
      new THREE.MeshBasicMaterial({ color: ring.color, transparent: true, opacity: ring.opacity }),
    );
    mesh.rotation.set(ring.x, ring.y, ring.z);
    orbitGroup.add(mesh);
  }

  const routeMaterial = new THREE.LineBasicMaterial({ color: 0xd7ed7c, transparent: true, opacity: 0.78 });
  for (const [start, end, lift] of [
    [new THREE.Vector3(-1.3, 0.54, 0.72), new THREE.Vector3(1.16, -0.28, 0.88), 1.03],
    [new THREE.Vector3(-0.88, -0.92, 0.74), new THREE.Vector3(0.95, 0.97, 0.73), 1.24],
    [new THREE.Vector3(-0.12, 1.47, 0.68), new THREE.Vector3(1.12, -0.95, 0.65), 1.08],
  ]) {
    const midpoint = start.clone().add(end).multiplyScalar(0.5);
    midpoint.z += lift;
    const curve = new THREE.QuadraticBezierCurve3(start, midpoint, end);
    const route = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(50)), routeMaterial);
    world.add(route);
  }

  const currencySprites = [];
  const symbols = [
    { symbol: "$", code: "USD", color: "#d7ed7c", phase: 0.1 },
    { symbol: "C$", code: "CAD", color: "#ff9774", phase: 0.72 },
    { symbol: "€", code: "EUR", color: "#8cf0dc", phase: 1.35 },
    { symbol: "₿", code: "BTC", color: "#ffb347", phase: 1.98 },
    { symbol: "¥", code: "JPY", color: "#ff9a73", phase: 2.5 },
    { symbol: "₣", code: "CHF", color: "#92dec7", phase: 3.13 },
    { symbol: "£", code: "GBP", color: "#b7a7ff", phase: 3.75 },
    { symbol: "A$", code: "AUD", color: "#83bdff", phase: 4.36 },
    { symbol: "₹", code: "INR", color: "#84b9ff", phase: 5.1 },
    { symbol: "元", code: "CNY", color: "#f0cf75", phase: 5.72 },
  ];
  for (const currency of symbols) {
    const textureCanvas = document.createElement("canvas");
    textureCanvas.width = 192;
    textureCanvas.height = 192;
    const context = textureCanvas.getContext("2d");
    context.beginPath();
    context.arc(96, 96, 78, 0, Math.PI * 2);
    const coinFill = context.createRadialGradient(68, 61, 8, 96, 96, 82);
    coinFill.addColorStop(0, "rgba(49, 91, 87, .96)");
    coinFill.addColorStop(1, "rgba(12, 35, 40, .96)");
    context.fillStyle = coinFill;
    context.fill();
    context.lineWidth = 8;
    context.strokeStyle = currency.color;
    context.stroke();
    context.beginPath();
    context.arc(96, 96, 66, 0, Math.PI * 2);
    context.lineWidth = 1.5;
    context.strokeStyle = "rgba(238, 250, 239, .48)";
    context.stroke();
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#f4f2e9";
    context.font = "600 82px Manrope, sans-serif";
    context.fillText(currency.symbol, 96, 83);
    context.fillStyle = currency.color;
    context.font = "700 19px DM Sans, sans-serif";
    context.fillText(currency.code, 96, 146);
    const texture = new THREE.CanvasTexture(textureCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    sprite.scale.set(0.53, 0.53, 1);
    orbitGroup.add(sprite);
    currencySprites.push({ sprite, phase: currency.phase, tilt: 0.33 + random() * 0.45, radius: 2.46 + random() * 0.34 });
  }

  const dustPositions = [];
  for (let index = 0; index < 260; index += 1) {
    dustPositions.push((random() - 0.5) * 13, (random() - 0.5) * 7.5, (random() - 0.5) * 4 - 1.5);
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute("position", new THREE.Float32BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({ color: 0xd5f3d9, size: 0.018, transparent: true, opacity: 0.38 }));
  scene.add(dust);

  const pointer = new THREE.Vector2(0, 0);
  const target = new THREE.Vector2(0, 0);
  hero.addEventListener("pointermove", (event) => {
    const bounds = hero.getBoundingClientRect();
    pointer.x = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    pointer.y = (event.clientY - bounds.top) / bounds.height * 2 - 1;
  }, { passive: true });
  hero.addEventListener("pointerleave", () => pointer.set(0, 0), { passive: true });

  function resize() {
    const bounds = hero.getBoundingClientRect();
    const isMobile = bounds.width < 641;
    renderer.setSize(bounds.width, bounds.height, false);
    camera.aspect = bounds.width / bounds.height;
    camera.position.z = isMobile ? 8.8 : 9.5;
    camera.updateProjectionMatrix();
    world.position.set(isMobile ? 0.82 : 2.3, isMobile ? -1.52 : 0.1, 0);
    world.scale.setScalar(isMobile ? 0.74 : 1);
    draw();
  }

  const clock = new THREE.Clock();
  function draw() {
    const time = clock.getElapsedTime();
    target.x += (pointer.y * 0.14 - target.x) * 0.035;
    target.y += (pointer.x * 0.19 - target.y) * 0.035;
    world.rotation.x = target.x + Math.sin(time * 0.13) * 0.035;
    world.rotation.y = target.y + (reducedMotion ? 0 : time * 0.055);
    orbitGroup.rotation.y = reducedMotion ? 0 : -time * 0.095;
    for (const item of currencySprites) {
      const angle = item.phase + (reducedMotion ? 0 : time * 0.11);
      item.sprite.position.set(
        Math.cos(angle) * item.radius,
        Math.sin(angle * 0.76) * item.radius * item.tilt,
        Math.sin(angle) * item.radius * 0.72,
      );
    }
    renderer.render(scene, camera);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(hero);
  resize();
  if (!reducedMotion) renderer.setAnimationLoop(draw);
  window.bluebirdGlobe = { renderer, scene, camera, reducedMotion };
}

createCurrencyGlobe().catch(() => {
  document.body.classList.add("globe-fallback");
});