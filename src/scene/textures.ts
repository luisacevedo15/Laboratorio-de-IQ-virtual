import * as THREE from 'three';

function finalizeColorTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

function highResHeight(maxTextureSize: number): number {
  if (maxTextureSize >= 8192) return 8192;
  if (maxTextureSize >= 4096) return 4096;
  return 2048;
}

/** Procedural matte industrial gray ceramic laboratory floor tile texture with subtle grout joints */
export function createFloorTileTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8b9196';
  ctx.fillRect(0, 0, size, size);

  const tiles = 2;
  const tilePx = size / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shade = 148 + ((tx + ty) % 2) * 5;
      ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 3})`;
      ctx.fillRect(tx * tilePx + 3, ty * tilePx + 3, tilePx - 6, tilePx - 6);

      for (let i = 0; i < 190; i++) {
        const px = tx * tilePx + 6 + Math.random() * (tilePx - 12);
        const py = ty * tilePx + 6 + Math.random() * (tilePx - 12);
        const alpha = 0.04 + Math.random() * 0.06;
        ctx.fillStyle = Math.random() > 0.48 ? `rgba(38,44,48,${alpha})` : `rgba(230,235,238,${alpha})`;
        ctx.fillRect(px, py, 2, 2);
      }
    }
  }

  // Subtle darker mortar grout joints
  ctx.strokeStyle = '#6c7277';
  ctx.lineWidth = 4;
  for (let i = 0; i <= tiles; i++) {
    ctx.beginPath();
    ctx.moveTo(i * tilePx, 0);
    ctx.lineTo(i * tilePx, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * tilePx);
    ctx.lineTo(size, i * tilePx);
    ctx.stroke();
  }

  return finalizeColorTexture(canvas, maxAnisotropy, 12, 10);
}

/** Subtle matte industrial slate-green painted galvanized steel pipe surface texture */
export function createGalvanizedTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#314140';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 460; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 3 + Math.random() * 10;
    const delta = Math.floor((Math.random() - 0.5) * 18);
    ctx.fillStyle = `rgba(${49 + delta},${65 + delta},${64 + delta},0.32)`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + r, y + (Math.random() - 0.5) * r);
    ctx.lineTo(x + (Math.random() - 0.5) * r, y + r);
    ctx.closePath();
    ctx.fill();
  }

  return finalizeColorTexture(canvas, maxAnisotropy, 4, 2);
}

/** Diegetic industrial white stencil code painted directly onto dark pipes (P1–P12, no black plaque) */
export function createPipeStencilTexture(label: string, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Subtle painted-on edge shading so crisp white stencil reads cleanly against dark slate-green pipe
  ctx.font = '800 84px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(15, 23, 24, 0.55)';
  ctx.lineWidth = 6;
  ctx.strokeText(label, w / 2, h / 2 + 2);

  ctx.fillStyle = '#f4f6f8';
  ctx.fillText(label, w / 2, h / 2 + 2);

  return finalizeColorTexture(canvas, maxAnisotropy);
}

/**
 * Ultra-crisp high-contrast graduated piezometer board (up to 1024×8192).
 * Supports arbitrary floating-point [minCm, maxCm] bounds derived from z0[i] offsets so
 * all 12 boards sit at uniform physical height with exact Q0 communicating-vessels alignment.
 * Clearly distinguishes 10 cm / 5 cm / 1 cm (bold black + numerals), 0.5 cm (reinforced crimson),
 * and 0.1 cm (crisp dark #3f4448 millimeter ticks right to the glass tube edge).
 */
export function createPiezometerRulerTexture(
  minCm: number,
  maxCm: number,
  tapLabel: string,
  maxAnisotropy: number,
  maxTextureSize: number,
  topPadFrac = 0.055,
  botPadFrac = 0.026,
): THREE.CanvasTexture {
  const w = 1024;
  const h = highResHeight(maxTextureSize);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Pure matte white high-contrast backing
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  // Crisp dark frame borders so white boards separate cleanly from concrete walls
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 14, h);
  ctx.fillRect(w - 14, 0, 14, h);
  ctx.fillRect(0, h - 14, w, 14);
  ctx.fillRect(0, 0, w, 14);

  const topPadPx = Math.round(h * topPadFrac);
  const botPadPx = Math.round(h * botPadFrac);
  const usableH = h - topPadPx - botPadPx;
  const spanCm = maxCm - minCm;
  // Scale tick thickness & numeral size consistently per physical cm (matching ~40 px/cm at 4096)
  const pxPerCm = usableH / Math.max(1, spanCm);
  const scaleY = pxPerCm / 37.5;

  // Subtle narrow center track behind glass tube (strictly below top header plate)
  const trackHalfW = 58;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(w * 0.5 - trackHalfW, topPadPx, trackHalfW * 2, usableH);

  // Crisp track edge hairlines
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.5 - trackHalfW, topPadPx);
  ctx.lineTo(w * 0.5 - trackHalfW, h - botPadPx);
  ctx.moveTo(w * 0.5 + trackHalfW, topPadPx);
  ctx.lineTo(w * 0.5 + trackHalfW, h - botPadPx);
  ctx.stroke();

  const yForCm = (cm: number) => Math.round(topPadPx + ((maxCm - cm) / spanCm) * usableH) + 0.5;

  const mmStart = Math.ceil(minCm * 10 - 1e-6);
  const mmEnd = Math.floor(maxCm * 10 + 1e-6);

  ctx.textBaseline = 'middle';

  for (let mm = mmStart; mm <= mmEnd; mm++) {
    const cm = mm / 10;
    const y = yForCm(cm);
    const mod100 = ((mm % 100) + 100) % 100;
    const mod50 = ((mm % 50) + 50) % 50;
    const mod10 = ((mm % 10) + 10) % 10;
    const mod5 = ((mm % 5) + 5) % 5;

    const is10 = mod100 === 0;
    const is5 = mod50 === 0;
    const is1 = mod10 === 0;
    const isHalf = mod5 === 0 && !is1;

    // Dark high-contrast 0.1 cm millimeter ticks (#3f4448) clearly visible in close-up zoom
    let tickLen = 66;
    let lw = 2.0 * scaleY;
    let stroke = '#3f4448';

    if (is10) {
      tickLen = 196;
      lw = 5.6 * scaleY;
      stroke = '#020617';
    } else if (is5) {
      tickLen = 172;
      lw = 4.6 * scaleY;
      stroke = '#020617';
    } else if (is1) {
      tickLen = 138;
      lw = 3.5 * scaleY;
      stroke = '#020617';
    } else if (isHalf) {
      // Reinforced crimson accent for 0.5 cm half-centimeter marks
      tickLen = 104;
      lw = 3.1 * scaleY;
      stroke = '#b91c1c';
    }

    // Parallax-free alignment tie lines behind the glass tube
    if (is1) {
      ctx.strokeStyle = is5 ? 'rgba(15, 23, 42, 0.36)' : 'rgba(15, 23, 42, 0.18)';
      ctx.lineWidth = (is5 ? 2.6 : 1.6) * scaleY;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - trackHalfW, y);
      ctx.lineTo(w * 0.5 + trackHalfW, y);
      ctx.stroke();
    } else if (isHalf) {
      ctx.strokeStyle = 'rgba(185, 28, 28, 0.24)';
      ctx.lineWidth = 1.6 * scaleY;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - trackHalfW, y);
      ctx.lineTo(w * 0.5 + trackHalfW, y);
      ctx.stroke();
    }

    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;

    // Left ticks touching glass track edge
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - trackHalfW, y);
    ctx.lineTo(w * 0.5 - trackHalfW - tickLen, y);
    ctx.stroke();

    // Right ticks touching glass track edge
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + trackHalfW, y);
    ctx.lineTo(w * 0.5 + trackHalfW + tickLen, y);
    ctx.stroke();

    // Crisp numerals on EVERY 1 cm (larger bold on 5 & 10 cm)
    if (is1) {
      const valText = Math.round(cm).toString();
      const fontSize = Math.round((is10 ? 54 : is5 ? 48 : 34) * scaleY);
      ctx.font = `${is5 ? '800' : '700'} ${fontSize}px "IBM Plex Mono", monospace`;
      ctx.fillStyle = is5 ? '#020617' : '#1e293b';

      const xOffset = trackHalfW + (is5 ? 206 : 152);
      ctx.textAlign = 'right';
      ctx.fillText(valText, w * 0.5 - xOffset, y);
      ctx.textAlign = 'left';
      ctx.fillText(valText, w * 0.5 + xOffset, y);
    }
  }

  // Crisp high-contrast dark label on top of the white piezometer board (readable from across the lab)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(14, 14, w - 28, Math.max(20, topPadPx - 20));
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(14, topPadPx - 10, w - 28, 10);
  const headerFontPx = Math.min(340, Math.round(Math.max(36, (topPadPx - 20) * 0.74)));
  ctx.font = `800 ${headerFontPx}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tapLabel, w / 2, 14 + (topPadPx - 24) / 2, w - 60);

  return finalizeColorTexture(canvas, maxAnisotropy);
}

export interface HgBoardLayoutSpec {
  boardW: number;
  boardH: number;
  topPadFrac: number;
  botPadFrac: number;
  legOffsetM: number;
  glassRadiusM: number;
}

/**
 * Exact-aspect, high-resolution, anti-glare Mercury U-tube manometer scale (0–30 cm, 0.1 cm resolution).
 * Enforces canvas.width / canvas.height === boardW / boardH (identical px/cm on both axes),
 * matte warm paper backing (#eaede8), and bold high-contrast ink legible even in full view without loupe.
 */
export function createHgManometerRulerTexture(
  maxAnisotropy: number,
  maxTextureSize: number,
  layout: HgBoardLayoutSpec,
): { texture: THREE.CanvasTexture; width: number; height: number } {
  const aspect = layout.boardW / layout.boardH; // 0.28 / 0.56 = 0.5000 exactly
  const targetH = maxTextureSize >= 4096 ? 4096 : 2048;
  const h = targetH;
  const w = Math.round(h * aspect); // 2048 × 4096 (or 1024 × 2048) -> w/h === boardW/boardH
  const s = w / 2048; // Uniform isotropic pixel scale (identical in X and Y!)

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm anti-glare laboratory matte paper background (#eaede8)
  ctx.fillStyle = '#eaede8';
  ctx.fillRect(0, 0, w, h);

  // Crisp dark outer border
  const frameInset = Math.round(14 * s);
  ctx.strokeStyle = '#181e24';
  ctx.lineWidth = Math.max(3, Math.round(12 * s));
  ctx.strokeRect(frameInset, frameInset, w - frameInset * 2, h - frameInset * 2);

  const topPad = layout.topPadFrac * h;
  const botPad = layout.botPadFrac * h;
  const usableH = h - topPad - botPad;

  // =========================================================================
  // CLEAR TOP HEADER BANNER (generous margins; completely above brass fittings)
  // =========================================================================
  const headerMarginX = Math.round(46 * s);
  const headerTop = Math.round(40 * s);
  const headerH = Math.round(topPad * 0.54);
  const headerW = w - headerMarginX * 2;

  ctx.fillStyle = '#16202a';
  ctx.fillRect(headerMarginX, headerTop, headerW, headerH);

  // Subtle brass accent underline along header bottom
  ctx.fillStyle = '#c59a3e';
  ctx.fillRect(headerMarginX, headerTop + headerH - Math.round(9 * s), headerW, Math.round(9 * s));

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${Math.round(88 * s)}px "IBM Plex Sans", sans-serif`;
  ctx.fillText('MANÓMETRO VENTURI — Hg', w / 2, headerTop + headerH * 0.36, headerW - Math.round(60 * s));

  ctx.fillStyle = '#dbe4ee';
  ctx.font = `700 ${Math.round(56 * s)}px "IBM Plex Mono", monospace`;
  ctx.fillText(
    'Izq: Entrada   |   Der: Garganta',
    w / 2,
    headerTop + headerH * 0.74,
    headerW - Math.round(60 * s),
  );

  // Bold, dark unit indicator centered directly above the shared central scale
  ctx.fillStyle = '#1f262e';
  ctx.font = `800 ${Math.round(52 * s)}px "IBM Plex Mono", monospace`;
  ctx.fillText('ESCALA (cm)', w / 2, topPad - Math.round(74 * s));

  // =========================================================================
  // TUBE TRACK GEOMETRY (EXACT WORLD-TO-CANVAS ALIGNMENT)
  // =========================================================================
  const minCm = 0;
  const maxCm = 30;
  const spanCm = maxCm - minCm;
  const yForCm = (cm: number) => Math.round(topPad + ((maxCm - cm) / spanCm) * usableH) + 0.5;

  const pxPerMeter = w / layout.boardW;
  const legOffsetPx = layout.legOffsetM * pxPerMeter;
  const leftLegX = w * 0.5 - legOffsetPx;
  const rightLegX = w * 0.5 + legOffsetPx;
  const glassOuterHalfPx = layout.glassRadiusM * pxPerMeter;

  // Inner clear corridor between both glass tubes where ticks & single central numbers live
  const innerGapPad = Math.round(14 * s);
  const leftTickEdge = leftLegX + glassOuterHalfPx + innerGapPad;
  const rightTickEdge = rightLegX - glassOuterHalfPx - innerGapPad;

  // Subtle brighter matte backing channels behind both glass legs (makes dark Hg pop crisply)
  const channelHalf = glassOuterHalfPx + Math.round(8 * s);
  ctx.fillStyle = '#f2f4f0';
  ctx.fillRect(leftLegX - channelHalf, topPad - Math.round(18 * s), channelHalf * 2, usableH + Math.round(36 * s));
  ctx.fillRect(rightLegX - channelHalf, topPad - Math.round(18 * s), channelHalf * 2, usableH + Math.round(36 * s));

  // Subtle recessed edge guides along the vertical scale corridor
  ctx.strokeStyle = 'rgba(29, 35, 41, 0.34)';
  ctx.lineWidth = Math.max(2, 3.0 * s);
  ctx.beginPath();
  ctx.moveTo(leftTickEdge, yForCm(30));
  ctx.lineTo(leftTickEdge, yForCm(0));
  ctx.moveTo(rightTickEdge, yForCm(30));
  ctx.lineTo(rightTickEdge, yForCm(0));
  ctx.stroke();

  // Equilibrium zero-flow datum band at 15.0 cm
  const y15 = yForCm(15);
  ctx.fillStyle = 'rgba(158, 31, 31, 0.11)';
  ctx.fillRect(
    leftLegX - channelHalf,
    y15 - Math.round(14 * s),
    rightLegX + channelHalf - (leftLegX - channelHalf),
    Math.round(28 * s),
  );

  // =========================================================================
  // HIGH-CONTRAST GRADUATED 0–30 cm SHARED CENTRAL SCALE (0.1 cm RESOLUTION)
  //   5 cm   -> #0f1317 (charcoal black, bold long tick + large bold numeral)
  //   1 cm   -> #1d2329 (dark graphite, medium tick + crisp semibold numeral)
  //   0.5 cm -> #9e1f1f (deep crimson, intermediate tick)
  //   0.1 cm -> #343c45 (dark slate, >= 2 px so it stays sharp at full view)
  // =========================================================================
  const len5 = Math.round(162 * s);
  const len1 = Math.round(122 * s);
  const lenHalf = Math.round(92 * s);
  const lenMm = Math.round(62 * s);

  for (let mm = 0; mm <= spanCm * 10; mm++) {
    const cm = minCm + mm / 10;
    const y = yForCm(cm);
    const is5 = mm % 50 === 0;
    const is1 = mm % 10 === 0;
    const isHalf = mm % 5 === 0 && !is1;

    let tickLen = lenMm;
    let lw = Math.max(2.0, 3.2 * s);
    let stroke = '#343c45';

    if (is5) {
      tickLen = len5;
      lw = Math.max(4.5, 8.2 * s);
      stroke = '#0f1317';
    } else if (is1) {
      tickLen = len1;
      lw = Math.max(3.0, 5.4 * s);
      stroke = '#1d2329';
    } else if (isHalf) {
      tickLen = lenHalf;
      lw = Math.max(2.5, 4.4 * s);
      stroke = '#9e1f1f';
    }

    // Crisp alignment hairlines behind glass legs at 1 cm & 0.5 cm for direct reading without loupe
    if (is1 || isHalf) {
      ctx.strokeStyle = isHalf
        ? 'rgba(158, 31, 31, 0.34)'
        : is5
        ? 'rgba(15, 19, 23, 0.44)'
        : 'rgba(29, 35, 41, 0.24)';
      ctx.lineWidth = Math.max(1.5, (is5 ? 3.4 : 2.0) * s);
      ctx.beginPath();
      ctx.moveTo(leftLegX - glassOuterHalfPx, y);
      ctx.lineTo(leftLegX + glassOuterHalfPx, y);
      ctx.moveTo(rightLegX - glassOuterHalfPx, y);
      ctx.lineTo(rightLegX + glassOuterHalfPx, y);
      ctx.stroke();
    }

    // Symmetrical inner graduation ticks extending from each tube toward the shared center numbers
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(leftTickEdge, y);
    ctx.lineTo(leftTickEdge + tickLen, y);
    ctx.moveTo(rightTickEdge, y);
    ctx.lineTo(rightTickEdge - tickLen, y);
    ctx.stroke();

    // Single crisp central number column (legible in full view without needing the loupe!)
    if (is1) {
      ctx.fillStyle = is5 ? '#0f1317' : '#1d2329';
      ctx.font = `${is5 ? '800' : '700'} ${Math.round((is5 ? 76 : 48) * s)}px "IBM Plex Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.round(cm).toString(), w * 0.5, y);
    }
  }

  // Dark, crisp side leg labels outside tubes near top of scale (#1f262e)
  ctx.fillStyle = '#1f262e';
  ctx.font = `800 ${Math.round(46 * s)}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('ENT.', leftLegX * 0.44, yForCm(30) + Math.round(14 * s));
  ctx.fillText('GARG.', w - (w - rightLegX) * 0.44, yForCm(30) + Math.round(14 * s));

  const tex = finalizeColorTexture(canvas, maxAnisotropy);
  return {
    texture: tex,
    width: w,
    height: h,
  };
}

export interface TankRulerLayoutSpec {
  boardW: number;
  boardH: number;
  topPadFrac: number;
  botPadFrac: number;
  /** Fraction of topPad reserved at the very top for the unobstructed title banner */
  headerFracOfTopPad?: number;
}

/**
 * Exact-aspect, high-contrast, anti-glare vertical sight-glass ruler for tank gauging (AFORO 0–40 cm)
 * and elevated feed tank (0–120 cm). Enforces canvas.width / canvas.height === boardW / boardH so
 * typography and tick marks share identical px/cm on both axes with zero vertical squashing.
 */
export function createTankRulerTexture(
  minCm: number,
  maxCm: number,
  title: string,
  highlightMarksCm: number[],
  targetMarkCm: number | null,
  maxAnisotropy: number,
  maxTextureSize: number,
  layout: TankRulerLayoutSpec,
): { texture: THREE.CanvasTexture; width: number; height: number } {
  const aspect = layout.boardW / layout.boardH;
  const maxTexH = Math.min(maxTextureSize >= 8192 ? 8192 : maxTextureSize >= 4096 ? 4096 : 2048, maxTextureSize);
  // Target >= 1080 px width when vertical height fits within maxTexH, otherwise cap by maxTexH while preserving exact aspect
  const desiredW = 1080;
  let w: number;
  let h: number;
  if (Math.round(desiredW / aspect) <= maxTexH) {
    w = desiredW;
    h = Math.round(w / aspect);
  } else {
    h = maxTexH;
    w = Math.round(h * aspect);
  }

  // Uniform isotropic pixel scale (identical px/cm in X and Y!)
  const pxPerCm = w / (layout.boardW * 100);
  const s = w / 1080;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm matte anti-glare paper background (#eaede8)
  ctx.fillStyle = '#eaede8';
  ctx.fillRect(0, 0, w, h);

  // Thin crisp dark outer border (#262c33) separating board from metallic tank wall
  const borderW = Math.max(4, Math.round(10 * s));
  ctx.strokeStyle = '#262c33';
  ctx.lineWidth = borderW;
  ctx.strokeRect(borderW / 2, borderW / 2, w - borderW, h - borderW);

  const topPad = layout.topPadFrac * h;
  const botPad = layout.botPadFrac * h;
  const usableH = h - topPad - botPad;
  const spanCm = maxCm - minCm;
  const isGauging = highlightMarksCm.length > 0;
  const yForCm = (cm: number) => Math.round(topPad + ((maxCm - cm) / spanCm) * usableH) + 0.5;

  // Subtle vertical channel backing behind the clear glass tube (stops cleanly below top header)
  const trackHalfW = Math.round(1.15 * pxPerCm); // ~1.15 cm half-width behind sight tube
  const trackTopY = topPad - Math.round(1.2 * pxPerCm);
  const trackBotY = h - botPad + Math.round(1.2 * pxPerCm);
  ctx.fillStyle = '#dde2de';
  ctx.fillRect(w * 0.5 - trackHalfW, trackTopY, trackHalfW * 2, trackBotY - trackTopY);
  ctx.strokeStyle = '#9aa5af';
  ctx.lineWidth = Math.max(1.5, 2 * s);
  ctx.beginPath();
  ctx.moveTo(w * 0.5 - trackHalfW, trackTopY);
  ctx.lineTo(w * 0.5 - trackHalfW, trackBotY);
  ctx.moveTo(w * 0.5 + trackHalfW, trackTopY);
  ctx.lineTo(w * 0.5 + trackHalfW, trackBotY);
  ctx.stroke();

  // High-contrast gauging calibration bands (0, 5, 10, 15 cm) on discharge tank
  for (const mark of highlightMarksCm) {
    if (mark >= minCm && mark <= maxCm) {
      const y = yForCm(mark);
      const bandH = Math.max(12, Math.round(0.36 * pxPerCm));
      ctx.fillStyle = 'rgba(15, 76, 129, 0.14)';
      ctx.fillRect(borderW + 2, y - bandH / 2, w - (borderW + 2) * 2, bandH);
      ctx.strokeStyle = '#0f4c81';
      ctx.lineWidth = Math.max(3.5, 4.8 * s);
      ctx.beginPath();
      ctx.moveTo(borderW + 2, y);
      ctx.lineTo(w - borderW - 2, y);
      ctx.stroke();
    }
  }

  // High-contrast brick-red target band on elevated tank (e.g. 86 / 90 / 100 cm)
  if (targetMarkCm !== null && targetMarkCm >= minCm && targetMarkCm <= maxCm) {
    const yT = yForCm(targetMarkCm);
    const bandH = Math.max(12, Math.round(0.42 * pxPerCm));
    ctx.fillStyle = 'rgba(143, 35, 35, 0.20)';
    ctx.fillRect(borderW + 2, yT - bandH / 2, w - (borderW + 2) * 2, bandH);
    ctx.strokeStyle = '#1f2a36';
    ctx.lineWidth = Math.max(4, 6.2 * s);
    ctx.beginPath();
    ctx.moveTo(borderW + 2, yT);
    ctx.lineTo(w - borderW - 2, yT);
    ctx.stroke();
    ctx.strokeStyle = '#8f2323';
    ctx.lineWidth = Math.max(2.5, 3.6 * s);
    ctx.beginPath();
    ctx.moveTo(borderW + 2, yT);
    ctx.lineTo(w - borderW - 2, yT);
    ctx.stroke();
  }

  const totalMm = Math.round(spanCm * 10);
  const labelEveryCm = spanCm <= 45 ? 1 : 2;
  const availSide = w * 0.5 - trackHalfW - borderW - Math.round(14 * s);

  // Tick geometry proportional to isotropic side width
  const tickLen5 = Math.round(availSide * 0.44);
  const tickLen1 = Math.round(availSide * 0.34);
  const tickLenHalf = Math.round(availSide * 0.25);
  const tickLenMm = Math.round(availSide * 0.16);

  for (let mm = 0; mm <= totalMm; mm++) {
    const cm = minCm + mm / 10;
    const y = yForCm(cm);
    const is5 = mm % 50 === 0;
    const is1 = mm % 10 === 0;
    const isHalf = mm % 5 === 0 && !is1;

    let tickLen = tickLenMm;
    let lw = Math.max(1.5, 1.9 * s);
    let stroke = '#343c45';

    if (is5) {
      tickLen = tickLen5;
      lw = Math.max(3.6, 4.6 * s);
      stroke = '#0f1317';
    } else if (is1) {
      tickLen = tickLen1;
      lw = Math.max(2.6, 3.1 * s);
      stroke = '#1d2329';
    } else if (isHalf) {
      tickLen = tickLenHalf;
      lw = Math.max(2.2, 2.6 * s);
      stroke = '#9e1f1f';
    }

    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - trackHalfW, y);
    ctx.lineTo(w * 0.5 - trackHalfW - tickLen, y);
    ctx.moveTo(w * 0.5 + trackHalfW, y);
    ctx.lineTo(w * 0.5 + trackHalfW + tickLen, y);
    ctx.stroke();

    if (mm % (labelEveryCm * 10) === 0) {
      const rounded = Math.round(cm);
      const isHighlight =
        highlightMarksCm.includes(rounded) ||
        (targetMarkCm !== null && Math.abs(cm - targetMarkCm) < 0.01);

      if (isHighlight && isGauging) {
        // Bold dark-navy (#0f4c81) badge boxes with crisp white numbers for 0, 5, 10, 15 cm
        const badgeW = Math.round(availSide * 0.54);
        const badgeH = Math.max(26, Math.round(0.76 * pxPerCm));
        const padEdge = borderW + Math.round(12 * s);
        ctx.fillStyle = '#0f4c81';
        ctx.fillRect(padEdge, y - badgeH / 2, badgeW, badgeH);
        ctx.fillRect(w - padEdge - badgeW, y - badgeH / 2, badgeW, badgeH);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${Math.round(0.56 * pxPerCm)}px "IBM Plex Mono", monospace`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(`${rounded}`, padEdge + badgeW / 2, y + 1);
        ctx.fillText(`${rounded}`, w - padEdge - badgeW / 2, y + 1);
      } else if (isHighlight && targetMarkCm !== null) {
        // Bold brick-red (#8f2323) badge boxes for elevated tank target level
        const badgeW = Math.round(availSide * 0.56);
        const badgeH = Math.max(24, Math.round(0.88 * pxPerCm));
        const padEdge = borderW + Math.round(10 * s);
        ctx.fillStyle = '#8f2323';
        ctx.fillRect(padEdge, y - badgeH / 2, badgeW, badgeH);
        ctx.fillRect(w - padEdge - badgeW, y - badgeH / 2, badgeW, badgeH);
        ctx.fillStyle = '#ffffff';
        ctx.font = `800 ${Math.round(0.62 * pxPerCm)}px "IBM Plex Mono", monospace`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(`${rounded}`, padEdge + badgeW / 2, y + 1);
        ctx.fillText(`${rounded}`, w - padEdge - badgeW / 2, y + 1);
      } else {
        const fontPx = is5
          ? Math.round(Math.min(0.60 * pxPerCm, 54 * s))
          : Math.round(Math.min(0.42 * pxPerCm, 38 * s));
        ctx.fillStyle = is5 ? '#0f1317' : '#1d2329';
        ctx.font = `${is5 ? '800' : '700'} ${fontPx}px "IBM Plex Mono", monospace`;
        ctx.textBaseline = 'middle';
        const numGap = Math.round(12 * s);
        const xOff = trackHalfW + (is5 ? tickLen5 : tickLen1) + numGap;
        ctx.textAlign = 'right';
        ctx.fillText(rounded.toString(), w * 0.5 - xOff, y + 0.5);
        ctx.textAlign = 'left';
        ctx.fillText(rounded.toString(), w * 0.5 + xOff, y + 0.5);
      }
    }
  }

  // Unobstructed top header banner (#1f2a36 with crisp white text) strictly ABOVE the sight-glass top fitting
  const headerMarginX = borderW + Math.round(16 * s);
  const headerTopY = borderW + Math.round(16 * s);
  const headerFrac = layout.headerFracOfTopPad ?? 0.56;
  const headerH = Math.max(40, Math.round((topPad - headerTopY) * headerFrac));
  const headerW = w - headerMarginX * 2;

  ctx.fillStyle = '#1f2a36';
  ctx.fillRect(headerMarginX, headerTopY, headerW, headerH);

  // Subtle crisp bottom rule on header
  ctx.fillStyle = '#3b5268';
  ctx.fillRect(headerMarginX, headerTopY + headerH - Math.max(3, Math.round(6 * s)), headerW, Math.max(3, Math.round(6 * s)));

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(Math.min(headerH * 0.48, 88 * s))}px "IBM Plex Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, w / 2, headerTopY + headerH * 0.5, headerW - Math.round(40 * s));

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  return { texture: tex, width: w, height: h };
}

/** Hanging laboratory thermometer scale (0 to 50 °C, 0.5 °C ticks) */
export function createThermometerScaleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  const topPad = 170;
  const botPad = 170;
  const usableH = h - topPad - botPad;
  const yForC = (c: number) => Math.round(topPad + ((50 - c) / 50) * usableH) + 0.5;

  ctx.fillStyle = '#020617';
  ctx.font = '800 56px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('°C', w / 2, 78);

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(w / 2 - 22, topPad - 20, 44, usableH + 40);

  for (let half = 0; half <= 100; half++) {
    const c = half * 0.5;
    const y = yForC(c);
    const is5 = half % 10 === 0;
    const is1 = half % 2 === 0;

    const tickLen = is5 ? 92 : is1 ? 64 : 42;
    ctx.strokeStyle = is5 ? '#020617' : is1 ? '#0f172a' : '#b91c1c';
    ctx.lineWidth = is5 ? 4.4 : is1 ? 2.8 : 2.1;

    ctx.beginPath();
    ctx.moveTo(w / 2 - 26, y);
    ctx.lineTo(w / 2 - 26 - tickLen, y);
    ctx.moveTo(w / 2 + 26, y);
    ctx.lineTo(w / 2 + 26 + tickLen, y);
    ctx.stroke();

    if (is5) {
      ctx.fillStyle = '#020617';
      ctx.font = '800 44px "IBM Plex Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(Math.round(c).toString(), w / 2 - 126, y);
      ctx.textAlign = 'left';
      ctx.fillText(Math.round(c).toString(), w / 2 + 126, y);
    }
  }

  return finalizeColorTexture(canvas, maxAnisotropy);
}

/** High-contrast institutional wall placard for UNMSM Unit Operations Lab (matte light ivory + deep navy) */
export function createLabPlacardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Clean matte light background contrasting crisply against warm concrete wall
  ctx.fillStyle = '#f3f4ef';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#0e2544';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  ctx.fillStyle = '#0e2544';
  ctx.fillRect(12, 12, w - 24, 82);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 30px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('UNMSM · FIQ · LABORATORIO DE OPERACIONES UNITARIAS', w / 2, 53, w - 96);

  ctx.fillStyle = '#0c2240';
  ctx.font = '800 35px "IBM Plex Sans", sans-serif';
  ctx.fillText('PRÁCTICA 1: PÉRDIDAS POR FRICCIÓN (IQO071)', w / 2, 168, w - 96);

  ctx.fillStyle = '#1e3a5f';
  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.fillText('Tubería Acero Galv. Cd. 40 (2" y 1½") · Venturi Hg · 12 Piezómetros', w / 2, 244, w - 96);
  ctx.fillText('Mantener nivel constante en tanque elevado antes de registrar lecturas', w / 2, 304, w - 96);

  return finalizeColorTexture(canvas, maxAnisotropy);
}

/**
 * High-contrast cylindrical liquid-mercury shading map independent of bright RoomEnvironment:
 * near-black lateral edges (#14191f), dark graphite body (#262e36), and a crisp narrow silver
 * metallic specular band (#9aa4af) offset to the front-left meridian (Three.js CylinderGeometry u ≈ 0.90).
 */
export function createMercurySheenTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, '#262e36'); // Dark graphite center-front body
  grad.addColorStop(0.07, '#353e48'); // Subtle secondary glint on front-right
  grad.addColorStop(0.14, '#20272e');
  grad.addColorStop(0.24, '#14191f'); // Near-black right silhouette edge
  grad.addColorStop(0.50, '#14191f'); // Back face
  grad.addColorStop(0.76, '#14191f'); // Near-black left silhouette edge
  grad.addColorStop(0.84, '#232a32');
  grad.addColorStop(0.885, '#6d7782'); // Transition to vertical highlight
  grad.addColorStop(0.91, '#9aa4af'); // Crisp narrow silver metallic highlight band
  grad.addColorStop(0.935, '#4c5560');
  grad.addColorStop(0.97, '#262e36');
  grad.addColorStop(1.0, '#262e36');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = finalizeColorTexture(canvas, maxAnisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

