/* OMR Studio Pro — 1-Click Auto-Rotate, Skew-Proof & Quality-Aware OMR Engine */
(function () {
  'use strict';

  // Safalta Express 50Q Canonical Dimensions (1000:717 * 1.4)
  const SAFALTA_W = 1400;
  const SAFALTA_H = 1004;
  const SAFALTA_CORNERS = [
    { x: 37.8, y: 64.4 },
    { x: 1367.8, y: 64.4 },
    { x: 1367.8, y: 1002.4 },
    { x: 37.8, y: 1002.4 }
  ];

  // Universal Custom A4 Dimensions
  const CUSTOM_W = 1200;
  const CUSTOM_H = 1697;
  const FID_OFFSET = 55;
  const FID_SIZE = 34;

  const state = {
    tab: 'scanner',
    config: {
      templateMode: 'safalta50',
      scanEngine: 'ai',
      coachingName: 'सफलता एक्सप्रेस कोचिंग सेंटर',
      examTitle: 'Objective Practice Test',
      totalQuestions: 50,
      optionsCount: 4,
      columns: 4,
      marksCorrect: 1,
      fillThreshold: 0.48,
      ambiguityMargin: 0.09,
      doubleMarkInvalid: true,
      autoScanOnUpload: true,
      gridBox: { left: 0.09, top: 0.23, right: 0.91, bottom: 0.92 }
    },
    activeSet: 'A',
    answerKeys: { A: [], B: [], C: [], D: [] },
    sourceImage: null,
    corners: [
      { x: 60, y: 60 },
      { x: 540, y: 60 },
      { x: 540, y: 740 },
      { x: 60, y: 740 }
    ],
    draggingCornerIdx: -1,
    viewMode: 'source',
    rectifiedCanvas: document.createElement('canvas'),
    scanResult: null,
    diagnostics: null, // { blurScore, avgLum, autoBrightened, autoRotated90, skewDeg, issues: [] }
    selectedQuestionIdx: -1,
    filterMode: 'all',
    studentName: '',
    rollNumber: '',
    results: []
  };

  function getCanonSize() {
    return state.config.templateMode === 'safalta50'
      ? { w: SAFALTA_W, h: SAFALTA_H }
      : { w: CUSTOM_W, h: CUSTOM_H };
  }

  function initDefaultKeys() {
    const letters = ['A', 'B', 'C', 'D', 'E'];
    ['A', 'B', 'C', 'D'].forEach((setCode, sIdx) => {
      const arr = [];
      for (let i = 0; i < 200; i++) {
        arr.push(letters[(i + sIdx) % state.config.optionsCount]);
      }
      state.answerKeys[setCode] = arr;
    });
  }

  function loadSavedState() {
    try {
      const raw = sessionStorage.getItem('omr_studio_pro_v2');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.config) Object.assign(state.config, parsed.config);
      if (parsed.answerKeys) state.answerKeys = parsed.answerKeys;
      if (Array.isArray(parsed.results)) state.results = parsed.results;
      if (parsed.activeSet) state.activeSet = parsed.activeSet;
    } catch (e) {
      // Ignore storage errors
    }
  }

  function saveAppState() {
    try {
      sessionStorage.setItem(
        'omr_studio_pro_v2',
        JSON.stringify({
          config: state.config,
          answerKeys: state.answerKeys,
          results: state.results,
          activeSet: state.activeSet
        })
      );
    } catch (e) {
      // Ignore storage errors
    }
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  function getBubbleLayout() {
    if (state.config.templateMode === 'safalta50') {
      const scale = 1.4;
      const colXs = [
        [91.0, 125.0, 158.0, 192.0],
        [333.0, 367.0, 401.0, 435.0],
        [576.0, 610.0, 643.5, 677.0],
        [818.0, 852.0, 886.0, 920.0]
      ];
      const numXs = [72, 314, 557, 799];
      const letters = ['A', 'B', 'C', 'D'];
      const r = 11.0 * scale;
      const items = [];

      for (let q = 0; q < 50; q++) {
        const colIdx = Math.floor(q / 13);
        const rowIdx = q % 13;
        const cy = (289.5 + rowIdx * 29.3) * scale;
        const bubbles = letters.map((letter, oIdx) => ({
          letter,
          cx: colXs[colIdx][oIdx] * scale,
          cy,
          r
        }));
        items.push({
          qIndex: q,
          qNumber: q + 1,
          qNumX: numXs[colIdx] * scale,
          cy,
          bubbles
        });
      }
      return items;
    }

    const { totalQuestions, optionsCount, columns, gridBox } = state.config;
    const qPerCol = Math.ceil(totalQuestions / columns);
    const gx = gridBox.left * CUSTOM_W;
    const gy = gridBox.top * CUSTOM_H;
    const gw = (gridBox.right - gridBox.left) * CUSTOM_W;
    const gh = (gridBox.bottom - gridBox.top) * CUSTOM_H;

    const colGap = columns > 1 ? 26 : 0;
    const colWidth = (gw - colGap * (columns - 1)) / columns;
    const rowHeight = gh / Math.max(qPerCol, 1);

    const maxRByRow = rowHeight * 0.34;
    const maxRByCol = (colWidth * 0.68) / (optionsCount * 2.5);
    const radius = Math.max(7, Math.min(18, Math.min(maxRByRow, maxRByCol)));

    const items = [];
    const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, optionsCount);

    for (let q = 0; q < totalQuestions; q++) {
      const colIdx = Math.floor(q / qPerCol);
      const rowIdx = q % qPerCol;
      const colX = gx + colIdx * (colWidth + colGap);
      const cy = gy + (rowIdx + 0.5) * rowHeight;
      const qNumX = colX + colWidth * 0.12;
      const optStartX = colX + colWidth * 0.32;
      const optSpan = colWidth * 0.62;
      const optStep = optionsCount > 1 ? optSpan / (optionsCount - 1) : 0;

      const bubbles = letters.map((letter, oIdx) => ({
        letter,
        cx: optStartX + oIdx * optStep,
        cy,
        r: radius
      }));

      items.push({ qIndex: q, qNumber: q + 1, qNumX, cy, bubbles });
    }
    return items;
  }

  function rotateSourceCanvas(deg) {
    if (!state.sourceImage) return;
    const src = state.sourceImage;
    const c = document.createElement('canvas');
    const rad = (deg * Math.PI) / 180;
    if (Math.abs(deg) === 90 || Math.abs(deg) === 270) {
      c.width = src.height;
      c.height = src.width;
    } else {
      c.width = src.width;
      c.height = src.height;
    }
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(src, -src.width / 2, -src.height / 2);
    state.sourceImage = c;
  }

  function runPhotoDiagnostics(img) {
    const temp = document.createElement('canvas');
    const scale = Math.min(1, 500 / Math.max(img.width, img.height));
    const sw = Math.max(40, Math.round(img.width * scale));
    const sh = Math.max(40, Math.round(img.height * scale));
    temp.width = sw;
    temp.height = sh;
    const ctx = temp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;

    const gray = new Float32Array(sw * sh);
    let lumSum = 0;
    for (let i = 0; i < sw * sh; i++) {
      const idx = i * 4;
      const g = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      gray[i] = g;
      lumSum += g;
    }
    const avgLum = lumSum / (sw * sh);

    let lapSum = 0;
    let lapSqSum = 0;
    let count = 0;
    for (let y = 1; y < sh - 1; y++) {
      for (let x = 1; x < sw - 1; x++) {
        const c = gray[y * sw + x];
        const lap = gray[(y - 1) * sw + x] + gray[(y + 1) * sw + x] + gray[y * sw + (x - 1)] + gray[y * sw + (x + 1)] - 4 * c;
        lapSum += lap;
        lapSqSum += lap * lap;
        count++;
      }
    }
    const meanLap = lapSum / Math.max(count, 1);
    const blurScore = lapSqSum / Math.max(count, 1) - meanLap * meanLap;

    const issues = [];
    if (blurScore < 75) issues.push('Photo thodi blurry hai — results verify kar lein');
    if (avgLum < 95) issues.push('Low light detected — auto-contrast boost applied');

    return {
      blurScore: Math.round(blurScore),
      avgLum: Math.round(avgLum),
      autoBrightened: avgLum < 110,
      autoRotated90: false,
      skewDeg: 0,
      issues
    };
  }

  function computeHomography(srcPts, dstPts) {
    const A = [];
    const B = [];
    for (let i = 0; i < 4; i++) {
      const x = srcPts[i].x;
      const y = srcPts[i].y;
      const u = dstPts[i].x;
      const v = dstPts[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      B.push(v);
    }

    const n = 8;
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i + 1; k < n; k++) {
        if (Math.abs(A[k][i]) > Math.abs(A[maxRow][i])) maxRow = k;
      }
      [A[i], A[maxRow]] = [A[maxRow], A[i]];
      [B[i], B[maxRow]] = [B[maxRow], B[i]];

      const pivot = A[i][i];
      if (Math.abs(pivot) < 1e-10) continue;

      for (let j = i; j < n; j++) A[i][j] /= pivot;
      B[i] /= pivot;

      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const factor = A[k][i];
        for (let j = i; j < n; j++) A[k][j] -= factor * A[i][j];
        B[k] -= factor * B[i];
      }
    }

    return [B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[7], 1];
  }

  function autoDetectCorners(img) {
    const w = img.width;
    const h = img.height;
    const temp = document.createElement('canvas');
    const scale = Math.min(1, 640 / Math.max(w, h));
    const sw = Math.round(w * scale);
    const sh = Math.round(h * scale);
    temp.width = sw;
    temp.height = sh;
    const ctx = temp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;

    const gray = new Float32Array(sw * sh);
    for (let i = 0; i < sw * sh; i++) {
      const idx = i * 4;
      gray[i] = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    }

    if (state.config.templateMode === 'safalta50') {
      function fitLineRANSAC(pts, isVertical) {
        if (pts.length < 6) return null;
        let bestInliers = [];
        const n = pts.length;
        const step = Math.max(1, Math.floor(n / 18));
        for (let i = 0; i < n; i += step) {
          for (let k = i + 2; k < n; k += step) {
            const p1 = pts[i];
            const p2 = pts[k];
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy);
            if (len < 25) continue;
            const a = -dy / len;
            const b = dx / len;
            const c = -(a * p1.x + b * p1.y);
            const inliers = [];
            for (let m = 0; m < n; m++) {
              const dist = Math.abs(a * pts[m].x + b * pts[m].y + c);
              if (dist <= 2.6) inliers.push(pts[m]);
            }
            if (inliers.length > bestInliers.length) bestInliers = inliers;
          }
        }
        if (bestInliers.length < 5) return null;
        let sX = 0, sY = 0, sXX = 0, sXY = 0;
        const cnt = bestInliers.length;
        for (let i = 0; i < cnt; i++) {
          const u = isVertical ? bestInliers[i].y : bestInliers[i].x;
          const v = isVertical ? bestInliers[i].x : bestInliers[i].y;
          sX += u;
          sY += v;
          sXX += u * u;
          sXY += u * v;
        }
        const denom = cnt * sXX - sX * sX;
        if (Math.abs(denom) < 1e-6) return null;
        const m = (cnt * sXY - sX * sY) / denom;
        const b = (sY - m * sX) / cnt;
        return isVertical ? { A: 1, B: -m, C: -b } : { A: -m, B: 1, C: -b };
      }

      function intersectLines(L1, L2) {
        if (!L1 || !L2) return null;
        const det = L1.A * L2.B - L2.A * L1.B;
        if (Math.abs(det) < 1e-6) return null;
        return {
          x: (L1.B * L2.C - L2.B * L1.C) / det,
          y: (L2.A * L1.C - L1.A * L2.C) / det
        };
      }

      const topPts = [];
      const botPts = [];
      const leftPts = [];
      const rightPts = [];
      const rays = 64;

      for (let i = 0; i < rays; i++) {
        const x = Math.round(sw * (0.12 + (0.76 * i) / (rays - 1)));
        for (let y = 5; y < Math.floor(sh * 0.38); y++) {
          const v = gray[y * sw + x];
          if (v < 115) {
            const inLum = (gray[(y + 4) * sw + x] + gray[(y + 7) * sw + x]) * 0.5;
            const outLum = gray[Math.max(0, y - 3) * sw + x];
            if (inLum > v + 40 && outLum > v + 20) {
              topPts.push({ x, y });
              break;
            }
          }
        }
        for (let y = sh - 5; y > Math.floor(sh * 0.62); y--) {
          const v = gray[y * sw + x];
          if (v < 115) {
            const inLum = (gray[(y - 4) * sw + x] + gray[(y - 7) * sw + x]) * 0.5;
            if (inLum > v + 40) {
              botPts.push({ x, y });
              break;
            }
          }
        }
      }

      for (let i = 0; i < rays; i++) {
        const y = Math.round(sh * (0.14 + (0.72 * i) / (rays - 1)));
        for (let x = 4; x < Math.floor(sw * 0.35); x++) {
          const v = gray[y * sw + x];
          if (v < 115) {
            const inLum = (gray[y * sw + (x + 4)] + gray[y * sw + (x + 7)]) * 0.5;
            const outLum = gray[y * sw + Math.max(0, x - 3)];
            if (inLum > v + 40 && outLum > v + 20) {
              leftPts.push({ x, y });
              break;
            }
          }
        }
        for (let x = sw - 4; x > Math.floor(sw * 0.65); x--) {
          const v = gray[y * sw + x];
          if (v < 115) {
            const inLum = (gray[y * sw + (x - 4)] + gray[y * sw + (x - 7)]) * 0.5;
            const outLum = gray[y * sw + Math.min(sw - 1, x + 3)];
            if (inLum > v + 40 && outLum > v + 20) {
              rightPts.push({ x, y });
              break;
            }
          }
        }
      }

      const lTop = fitLineRANSAC(topPts, false);
      const lBot = fitLineRANSAC(botPts, false);
      const lLeft = fitLineRANSAC(leftPts, true);
      const lRight = fitLineRANSAC(rightPts, true);

      const tl = intersectLines(lTop, lLeft);
      const tr = intersectLines(lTop, lRight);
      const br = intersectLines(lBot, lRight);
      const bl = intersectLines(lBot, lLeft);

      if (tl && tr && br && bl) {
        const areaW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
        const areaH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
        if (areaW > sw * 0.45 && areaH > sh * 0.45) {
          state.corners = [
            { x: tl.x / scale, y: tl.y / scale },
            { x: tr.x / scale, y: tr.y / scale },
            { x: br.x / scale, y: br.y / scale },
            { x: bl.x / scale, y: bl.y / scale }
          ];
          return true;
        }
      }

      state.corners = [
        { x: w * 0.027, y: h * 0.064 },
        { x: w * 0.977, y: h * 0.064 },
        { x: w * 0.977, y: h * 0.996 },
        { x: w * 0.027, y: h * 0.996 }
      ];
      return false;
    }

    // Custom Mode: Search 4 quadrants for solid black fiducial squares
    const box = Math.max(6, Math.round(Math.min(sw, sh) * 0.024));
    const half = Math.floor(box / 2);

    function findCornerInRegion(x0, y0, x1, y1) {
      let bestScore = Infinity;
      let bestX = (x0 + x1) / 2;
      let bestY = (y0 + y1) / 2;

      for (let y = y0 + half + 2; y < y1 - half - 2; y += 2) {
        for (let x = x0 + half + 2; x < x1 - half - 2; x += 2) {
          let innerSum = 0;
          let innerCount = 0;
          for (let dy = -half; dy <= half; dy += 2) {
            for (let dx = -half; dx <= half; dx += 2) {
              innerSum += gray[(y + dy) * sw + (x + dx)];
              innerCount++;
            }
          }
          const innerMean = innerSum / innerCount;
          if (innerMean > 110) continue;

          let outerSum = 0;
          let outerCount = 0;
          const rOut = half + Math.max(4, Math.round(box * 0.6));
          for (let dy = -rOut; dy <= rOut; dy += rOut) {
            for (let dx = -rOut; dx <= rOut; dx += rOut) {
              if (dx === 0 && dy === 0) continue;
              const ox = Math.min(sw - 1, Math.max(0, x + dx));
              const oy = Math.min(sh - 1, Math.max(0, y + dy));
              outerSum += gray[oy * sw + ox];
              outerCount++;
            }
          }
          const outerMean = outerSum / outerCount;
          const contrast = outerMean - innerMean;
          const score = innerMean - contrast * 0.85;
          if (contrast > 55 && score < bestScore) {
            bestScore = score;
            bestX = x;
            bestY = y;
          }
        }
      }

      if (bestScore === Infinity) return null;
      return { x: bestX / scale, y: bestY / scale };
    }

    const qW = Math.floor(sw * 0.28);
    const qH = Math.floor(sh * 0.28);
    const tl = findCornerInRegion(0, 0, qW, qH);
    const tr = findCornerInRegion(sw - qW, 0, sw, qH);
    const br = findCornerInRegion(sw - qW, sh - qH, sw, sh);
    const bl = findCornerInRegion(0, sh - qH, qW, sh);

    if (tl && tr && br && bl) {
      state.corners = [tl, tr, br, bl];
      return true;
    }

    state.corners = [
      { x: w * 0.05, y: h * 0.05 },
      { x: w * 0.95, y: h * 0.05 },
      { x: w * 0.95, y: h * 0.95 },
      { x: w * 0.05, y: h * 0.95 }
    ];
    return false;
  }

  // Warp sourceImage into canonical rectifiedCanvas with optional Auto-Contrast Boost
  function warpToCanonical(boostContrast = false) {
    if (!state.sourceImage) return null;
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = state.sourceImage.width;
    srcCanvas.height = state.sourceImage.height;
    const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    sCtx.drawImage(state.sourceImage, 0, 0);
    const sData = sCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height).data;
    const sw = srcCanvas.width;
    const sh = srcCanvas.height;

    const { w: CW, h: CH } = getCanonSize();
    const dstCanvas = state.rectifiedCanvas;
    dstCanvas.width = CW;
    dstCanvas.height = CH;
    const dCtx = dstCanvas.getContext('2d', { willReadFrequently: true });
    const dImg = dCtx.createImageData(CW, CH);
    const dData = dImg.data;

    const canonCorners =
      state.config.templateMode === 'safalta50'
        ? SAFALTA_CORNERS
        : [
            { x: FID_OFFSET, y: FID_OFFSET },
            { x: CUSTOM_W - FID_OFFSET, y: FID_OFFSET },
            { x: CUSTOM_W - FID_OFFSET, y: CUSTOM_H - FID_OFFSET },
            { x: FID_OFFSET, y: CUSTOM_H - FID_OFFSET }
          ];

    const H = computeHomography(canonCorners, state.corners);

    for (let y = 0; y < CH; y++) {
      for (let x = 0; x < CW; x++) {
        const denom = H[6] * x + H[7] * y + H[8];
        const sx = (H[0] * x + H[1] * y + H[2]) / denom;
        const sy = (H[3] * x + H[4] * y + H[5]) / denom;

        const dIdx = (y * CW + x) * 4;
        if (sx >= 0 && sx < sw - 1 && sy >= 0 && sy < sh - 1) {
          const x0 = sx | 0;
          const y0 = sy | 0;
          const fx = sx - x0;
          const fy = sy - y0;

          const i00 = (y0 * sw + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + sw * 4;
          const i11 = i01 + 4;

          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;

          let r = sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11;
          let g = sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11;
          let b = sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11;

          if (boostContrast) {
            r = Math.min(255, Math.max(0, (r - 128) * 1.25 + 150));
            g = Math.min(255, Math.max(0, (g - 128) * 1.25 + 150));
            b = Math.min(255, Math.max(0, (b - 128) * 1.25 + 150));
          }

          dData[dIdx] = r;
          dData[dIdx + 1] = g;
          dData[dIdx + 2] = b;
          dData[dIdx + 3] = 255;
        } else {
          dData[dIdx] = 248;
          dData[dIdx + 1] = 250;
          dData[dIdx + 2] = 252;
          dData[dIdx + 3] = 255;
        }
      }
    }

    dCtx.putImageData(dImg, 0, 0);
    return dImg;
  }

  // Evaluate all bubbles with Adaptive Local Contrast + Row-Baseline Safeguard
  function analyzeRectifiedSheet() {
    if (!state.sourceImage) return;
    if (!state.diagnostics) {
      state.diagnostics = runPhotoDiagnostics(state.sourceImage);
    }

    // Calculate detected skew angle in degrees
    const topDx = state.corners[1].x - state.corners[0].x;
    const topDy = state.corners[1].y - state.corners[0].y;
    state.diagnostics.skewDeg = Math.round(Math.abs((Math.atan2(topDy, topDx) * 180) / Math.PI) * 10) / 10;

    const imgData = warpToCanonical(state.diagnostics.autoBrightened);
    if (!imgData) return;

    const { w: CW, h: CH } = getCanonSize();
    const data = imgData.data;
    // Ink-aware luminance: strongly darkens BOTH blue ballpoint pen and black pen!
    const gray = new Float32Array(CW * CH);
    for (let i = 0; i < CW * CH; i++) {
      const idx = i * 4;
      const r = data[idx], g = data[idx + 1], b = data[idx + 2];
      const baseLum = Math.min(r, g, 0.299 * r + 0.587 * g + 0.114 * b);
      const blueChroma = Math.max(0, b - Math.max(r, g));
      gray[i] = Math.max(0, baseLum - blueChroma * 0.65);
    }

    const layout = getBubbleLayout();
    const key = state.answerKeys[state.activeSet] || [];
    const { fillThreshold, ambiguityMargin, doubleMarkInvalid } = state.config;

    const questions = layout.map((qItem) => {
      const bubbleScores = qItem.bubbles.map((b) => {
        const cx = Math.round(b.cx);
        const cy = Math.round(b.cy);
        const rInner = Math.max(3, b.r * 0.72);
        const rOuterMin = b.r * 1.35;
        const rOuterMax = b.r * 1.9;
        const rBound = Math.ceil(rOuterMax);

        let bgSum = 0;
        let bgCount = 0;
        for (let dy = -rBound; dy <= rBound; dy++) {
          for (let dx = -rBound; dx <= rBound; dx++) {
            const distSq = dx * dx + dy * dy;
            if (distSq >= rOuterMin * rOuterMin && distSq <= rOuterMax * rOuterMax) {
              const px = cx + dx;
              const py = cy + dy;
              if (px >= 0 && px < CW && py >= 0 && py < CH) {
                bgSum += gray[py * CW + px];
                bgCount++;
              }
            }
          }
        }
        const bgLum = bgCount > 0 ? bgSum / bgCount : 230;
        const darkCutoff = bgLum * 0.74;

        let coreSum = 0;
        let coreCount = 0;
        let darkPixels = 0;
        const rInCeil = Math.ceil(rInner);
        for (let dy = -rInCeil; dy <= rInCeil; dy++) {
          for (let dx = -rInCeil; dx <= rInCeil; dx++) {
            if (dx * dx + dy * dy <= rInner * rInner) {
              const px = cx + dx;
              const py = cy + dy;
              if (px >= 0 && px < CW && py >= 0 && py < CH) {
                const val = gray[py * CW + px];
                coreSum += val;
                coreCount++;
                if (val < darkCutoff) darkPixels++;
              }
            }
          }
        }

        const coreLum = coreCount > 0 ? coreSum / coreCount : 230;
        const contrastRatio = Math.max(0, (bgLum - coreLum) / Math.max(bgLum, 45));
        const fillFraction = coreCount > 0 ? darkPixels / coreCount : 0;
        const score = 0.55 * contrastRatio + 0.45 * fillFraction;

        return { letter: b.letter, cx: b.cx, cy: b.cy, r: b.r, score };
      });

      const sorted = [...bubbleScores].sort((a, b) => b.score - a.score);
      const top = sorted[0];
      const second = sorted[1] || { score: 0, letter: '' };
      const baseline = sorted[sorted.length - 1].score;
      const deltaFromBlank = top.score - baseline;

      let detected = null;
      let status = 'blank';
      let needsReview = false;
      let reason = '';

      if (top.score < fillThreshold || deltaFromBlank < 0.14) {
        detected = null;
        status = 'blank';
        if (top.score >= fillThreshold * 0.86 && deltaFromBlank >= 0.1) {
          needsReview = true;
          reason = `Faint mark on (${top.letter.toLowerCase()}) (${Math.round(top.score * 100)}%)`;
        }
      } else if (
        second.score >= fillThreshold * 0.85 &&
        second.score - baseline >= 0.11
      ) {
        detected = 'DOUBLE';
        status = 'double';
        needsReview = true;
        reason = `2 bubbles colored: (${top.letter.toLowerCase()}) & (${second.letter.toLowerCase()}) — Marked Wrong`;
      } else {
        detected = top.letter;
        if (top.score < fillThreshold + 0.08) {
          needsReview = true;
          reason = `Low confidence on (${top.letter.toLowerCase()}) (${Math.round(top.score * 100)}%)`;
        }
      }

      const correctAns = key[qItem.qIndex] || 'A';
      const evalStatus = computeEvalStatus(detected, status, correctAns);

      return {
        qIndex: qItem.qIndex,
        qNumber: qItem.qNumber,
        bubbles: bubbleScores,
        detected,
        manualOverride: null,
        rawStatus: status,
        evalStatus,
        correctAns,
        needsReview,
        reason
      };
    });

    state.scanResult = {
      questions,
      summary: summarizeQuestions(questions)
    };
    state.viewMode = 'rectified';
    renderDiagnosticsBanner();
    renderScannerView();
    renderResultsSidebar();
  }

  async function analyzeWithOpenRouterAI() {
    if (!state.sourceImage) return;
    const overlay = document.getElementById('aiLoadingOverlay');
    if (overlay) overlay.classList.remove('hidden');

    try {
      // Prepare clean JPEG of the rectified/source sheet for high-accuracy Vision AI
      if (!state.diagnostics) state.diagnostics = runPhotoDiagnostics(state.sourceImage);
      const topDx = state.corners[1].x - state.corners[0].x;
      const topDy = state.corners[1].y - state.corners[0].y;
      state.diagnostics.skewDeg = Math.round(Math.abs((Math.atan2(topDy, topDx) * 180) / Math.PI) * 10) / 10;

      // Send full clean source image (already auto-rotated & resized <=1600px) so NOTHING is ever cropped!
      const sendCanvas = document.createElement('canvas');
      sendCanvas.width = state.sourceImage.width;
      sendCanvas.height = state.sourceImage.height;
      sendCanvas.getContext('2d').drawImage(state.sourceImage, 0, 0);
      const imageBase64 = sendCanvas.toDataURL('image/jpeg', 0.9);

      const isSafalta = state.config.templateMode === 'safalta50';
      const totalQ = isSafalta ? 50 : state.config.totalQuestions;
      const optsCount = isSafalta ? 4 : state.config.optionsCount;

      const resp = await fetch('/api/ai-omr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, totalQuestions: totalQ, optionsCount: optsCount, isSafalta50: isSafalta, consensusMode: true })
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || `API returned ${resp.status}`);
      }

      const aiData = await resp.json();
      if (!aiData || !aiData.answers) throw new Error('Invalid AI response');

      // Auto-fill handwritten student name & roll number if detected
      if (aiData.studentName) {
        state.studentName = aiData.studentName;
        const nameEl = document.getElementById('inputStudentName');
        if (nameEl) nameEl.value = aiData.studentName;
      }
      if (aiData.rollNumber) {
        state.rollNumber = aiData.rollNumber;
        const rollEl = document.getElementById('inputRollNo');
        if (rollEl) rollEl.value = aiData.rollNumber;
      }

      // Also prepare rectifiedCanvas for visual display
      warpToCanonical(state.diagnostics.autoBrightened);
      const layout = getBubbleLayout();
      const key = state.answerKeys[state.activeSet] || [];

      const disagreements = aiData.disagreements || {};
      const questions = layout.map((qItem) => {
        const qKey = String(qItem.qNumber);
        const rawAns = aiData.answers[qKey];
        const diff = disagreements[qKey];
        let detected = null;
        let rawStatus = 'blank';
        let needsReview = false;
        let reason = '';

        if (rawAns === 'DOUBLE' || (typeof rawAns === 'string' && rawAns.toUpperCase() === 'DOUBLE')) {
          detected = 'DOUBLE';
          rawStatus = 'double';
          needsReview = true;
          reason = '2+ bubbles colored — Marked Wrong';
        } else if (typeof rawAns === 'string' && /^[A-E]$/i.test(rawAns.trim())) {
          detected = rawAns.trim().toUpperCase();
          rawStatus = 'ai';
        }

        if (diff) {
          needsReview = true;
          reason = `AI Consensus Check: AI-1 saw (${diff.ai1}) vs AI-2 saw (${diff.ai2}) — Please verify`;
        }

        const correctAns = key[qItem.qIndex] || 'A';
        const evalStatus = computeEvalStatus(detected, rawStatus, correctAns);

        return {
          qIndex: qItem.qIndex,
          qNumber: qItem.qNumber,
          bubbles: qItem.bubbles.map((b) => ({ ...b, score: b.letter === detected ? 0.95 : 0.1 })),
          detected,
          manualOverride: null,
          rawStatus,
          evalStatus,
          correctAns,
          needsReview,
          reason
        };
      });

      state.scanResult = {
        questions,
        summary: summarizeQuestions(questions),
        consensusMeta: {
          enabled: Boolean(aiData.consensusMode),
          agreedCount: aiData.agreedCount || totalQ,
          totalQuestions: totalQ,
          modelsUsed: aiData.modelsUsed || []
        }
      };
      state.viewMode = 'rectified';
      renderDiagnosticsBanner();
      renderScannerView();
      renderResultsSidebar();
      showToast(`AI Vision Checked! Obtain Marks: ${state.scanResult.summary.score}/${state.scanResult.summary.maxScore}`, 'success');
    } catch (err) {
      // Seamless fallback to improved Offline Blue+Black Ink Scanner (e.g., in Canvas preview or missing Vercel env key)
      analyzeRectifiedSheet();
      showToast(`Offline Scanner used (${err.message}). Set OPENROUTER_API_KEY in Vercel for AI Vision.`, 'warning');
    } finally {
      if (overlay) overlay.classList.add('hidden');
    }
  }

  function runSelectedScanEngine() {
    if (state.config.scanEngine === 'ai') {
      analyzeWithOpenRouterAI();
    } else {
      analyzeRectifiedSheet();
      if (state.scanResult) {
        showToast(`Checked! Obtain Marks: ${state.scanResult.summary.score}/${state.scanResult.summary.maxScore}`, 'success');
      }
    }
  }

  function renderDiagnosticsBanner() {
    const el = document.getElementById('diagnosticsBar');
    if (!el) return;
    if (!state.diagnostics) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    const d = state.diagnostics;
    const pills = [];

    pills.push(
      d.blurScore >= 75
        ? `<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">Sharpness: OK</span>`
        : `<span class="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">Blurry Photo (${d.blurScore})</span>`
    );
    pills.push(
      d.autoBrightened
        ? `<span class="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">Low Light: Auto-Brightened</span>`
        : `<span class="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">Lighting: Good</span>`
    );
    if (d.autoRotated90) {
      pills.push(`<span class="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">Auto-Rotated 90&deg;</span>`);
    }
    pills.push(`<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">Tilt Fixed: ${d.skewDeg}&deg;</span>`);

    el.innerHTML = pills.join('');
  }

  function computeEvalStatus(choice, rawStatus, correctAns) {
    if (choice === 'DOUBLE' || rawStatus === 'double') return 'double';
    if (!choice) return 'blank';
    return choice === correctAns ? 'correct' : 'wrong';
  }

  function summarizeQuestions(questions) {
    let correct = 0;
    let wrong = 0;
    let blank = 0;
    let doubleMarked = 0;
    let flagged = 0;

    questions.forEach((q) => {
      if (q.needsReview) flagged++;
      if (q.evalStatus === 'correct') correct++;
      else if (q.evalStatus === 'wrong') wrong++;
      else if (q.evalStatus === 'double') doubleMarked++;
      else blank++;
    });

    const { marksCorrect } = state.config;
    const totalQ = questions.length;
    const rawScore = correct * marksCorrect;
    const score = Math.round(rawScore * 100) / 100;
    const maxScore = totalQ * marksCorrect;
    const pct = maxScore > 0 ? Math.max(0, Math.round((score / maxScore) * 1000) / 10) : 0;

    return { correct, wrong, blank, doubleMarked, flagged, score, maxScore, pct };
  }

  function overrideQuestionAnswer(qIndex, newChoice) {
    if (!state.scanResult) return;
    const q = state.scanResult.questions[qIndex];
    if (!q) return;

    q.manualOverride = newChoice;
    q.detected = newChoice;
    q.rawStatus = newChoice ? 'manual' : 'blank';
    q.needsReview = false;
    q.reason = 'Verified manually';
    q.evalStatus = computeEvalStatus(newChoice, q.rawStatus, q.correctAns);

    state.scanResult.summary = summarizeQuestions(state.scanResult.questions);
    renderScannerView();
    renderResultsSidebar();
    showToast(`Q${q.qNumber} updated to ${newChoice || 'Blank'}`, 'success');
  }

  function renderScannerView() {
    const canvas = document.getElementById('omrCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    if (!state.sourceImage) {
      canvas.width = 760;
      canvas.height = 420;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 16px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('1-Click Check: Upload Student OMR Photo Above', canvas.width / 2, canvas.height / 2 - 10);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '400 13px Inter, sans-serif';
      ctx.fillText('Auto-rotates portrait photos, fixes tilt, and checks all 50 questions instantly', canvas.width / 2, canvas.height / 2 + 18);
      updateViewToggleButtons();
      return;
    }

    if (state.viewMode === 'source') {
      canvas.width = state.sourceImage.width;
      canvas.height = state.sourceImage.height;
      ctx.drawImage(state.sourceImage, 0, 0);

      ctx.save();
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = Math.max(2, canvas.width * 0.003);
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      state.corners.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);

      const handleR = Math.max(11, canvas.width * 0.016);
      const labels = ['TL', 'TR', 'BR', 'BL'];
      state.corners.forEach((pt, idx) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, handleR, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(30, 64, 175, 0.88)';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${Math.max(10, Math.round(handleR * 0.72))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labels[idx], pt.x, pt.y);
      });
      ctx.restore();
    } else {
      const { w: CW, h: CH } = getCanonSize();
      canvas.width = CW;
      canvas.height = CH;
      ctx.drawImage(state.rectifiedCanvas, 0, 0);

      if (state.scanResult) {
        state.scanResult.questions.forEach((q) => {
          const isSelected = q.qIndex === state.selectedQuestionIdx;

          const minScore = Math.min(...q.bubbles.map((x) => x.score));
          q.bubbles.forEach((b) => {
            const isDetected = q.detected === b.letter;
            const isDoubleColored =
              q.evalStatus === 'double' &&
              b.score >= state.config.fillThreshold * 0.85 &&
              b.score - minScore >= 0.11;
            const isCorrectAns = q.correctAns === b.letter;

            if (isDetected || isDoubleColored || (isCorrectAns && (q.evalStatus === 'wrong' || q.evalStatus === 'double'))) {
              ctx.beginPath();
              ctx.arc(b.cx, b.cy, b.r + 3, 0, Math.PI * 2);
              ctx.lineWidth = isSelected ? 4 : 2.5;

              if (q.evalStatus === 'double' && isDoubleColored) {
                ctx.strokeStyle = '#dc2626';
                ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
              } else if (q.evalStatus === 'double' && isCorrectAns) {
                ctx.strokeStyle = '#059669';
                ctx.fillStyle = 'rgba(5, 150, 105, 0.08)';
              } else if (q.needsReview) {
                ctx.strokeStyle = '#d97706';
                ctx.fillStyle = 'rgba(217, 119, 6, 0.2)';
              } else if (isDetected && q.evalStatus === 'correct') {
                ctx.strokeStyle = '#059669';
                ctx.fillStyle = 'rgba(5, 150, 105, 0.2)';
              } else if (isDetected && (q.evalStatus === 'wrong' || q.evalStatus === 'double')) {
                ctx.strokeStyle = '#dc2626';
                ctx.fillStyle = 'rgba(220, 38, 38, 0.2)';
              } else if (isCorrectAns && q.evalStatus === 'wrong') {
                ctx.strokeStyle = '#059669';
                ctx.fillStyle = 'rgba(5, 150, 105, 0.08)';
              }
              ctx.fill();
              ctx.stroke();
            } else if (isSelected) {
              ctx.beginPath();
              ctx.arc(b.cx, b.cy, b.r + 2, 0, Math.PI * 2);
              ctx.lineWidth = 1.5;
              ctx.strokeStyle = '#3b82f6';
              ctx.stroke();
            }
          });
        });
      }
    }
    updateViewToggleButtons();
  }

  function updateViewToggleButtons() {
    const srcBtn = document.getElementById('btnViewSource');
    const recBtn = document.getElementById('btnViewRectified');
    if (!srcBtn || !recBtn) return;
    if (state.viewMode === 'source') {
      srcBtn.className = 'px-3 py-1.5 text-xs font-semibold rounded bg-blue-800 text-white';
      recBtn.className = 'px-3 py-1.5 text-xs font-semibold rounded bg-slate-100 text-slate-700 hover:bg-slate-200';
    } else {
      recBtn.className = 'px-3 py-1.5 text-xs font-semibold rounded bg-blue-800 text-white';
      srcBtn.className = 'px-3 py-1.5 text-xs font-semibold rounded bg-slate-100 text-slate-700 hover:bg-slate-200';
    }
  }

  function renderResultsSidebar() {
    const summaryEl = document.getElementById('scanSummaryBox');
    const listEl = document.getElementById('questionReviewList');
    if (!summaryEl || !listEl) return;

    if (!state.scanResult) {
      summaryEl.innerHTML = `
        <div class="text-center py-6 text-slate-500 text-sm">
          Upload a student OMR photo — it will <strong>auto-align &amp; check</strong> automatically!
        </div>`;
      listEl.innerHTML = '';
      return;
    }

    const s = state.scanResult.summary;
    summaryEl.innerHTML = `
      <div class="grid grid-cols-2 gap-2 mb-3">
        <div class="p-3 rounded-lg bg-blue-50 border border-blue-200">
          <div class="text-xs font-medium text-blue-800">Obtain Marks</div>
          <div class="text-2xl font-bold text-blue-950 mono">${s.score} <span class="text-sm font-normal text-blue-700">/ ${s.maxScore}</span></div>
        </div>
        <div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div class="text-xs font-medium text-slate-600">Percentage</div>
          <div class="text-2xl font-bold text-slate-900 mono">${s.pct}%</div>
        </div>
      </div>
      <div class="grid grid-cols-4 gap-1.5 text-center text-xs">
        <div class="p-1.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">
          <div class="font-bold text-sm mono">${s.correct}</div>Correct
        </div>
        <div class="p-1.5 rounded bg-red-50 border border-red-200 text-red-800">
          <div class="font-bold text-sm mono">${s.wrong + s.doubleMarked}</div>Wrong
        </div>
        <div class="p-1.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
          <div class="font-bold text-sm mono">${s.blank}</div>Blank
        </div>
        <div class="p-1.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
          <div class="font-bold text-sm mono">${s.flagged}</div>Flagged
        </div>
      </div>
      ${
        state.scanResult.consensusMeta
          ? `<div class="mt-2.5 px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 flex items-center justify-between">
              <span class="font-semibold">Dual-AI Consensus</span>
              <span class="mono font-bold">${state.scanResult.consensusMeta.agreedCount}/${state.scanResult.consensusMeta.totalQuestions} Agreed</span>
            </div>`
          : ''
      }
    `;

    const optsCount = state.config.templateMode === 'safalta50' ? 4 : state.config.optionsCount;
    const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, optsCount);
    const filtered = state.scanResult.questions.filter((q) => {
      if (state.filterMode === 'flagged') return q.needsReview || q.evalStatus === 'double';
      if (state.filterMode === 'wrong') return q.evalStatus === 'wrong' || q.evalStatus === 'double';
      if (state.filterMode === 'blank') return q.evalStatus === 'blank';
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="text-center py-6 text-xs text-slate-500">No questions match this filter.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((q) => {
        const badgeClass =
          q.needsReview || q.evalStatus === 'double'
            ? 'bg-amber-100 text-amber-800 border-amber-300'
            : q.evalStatus === 'correct'
            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
            : q.evalStatus === 'wrong'
            ? 'bg-red-100 text-red-800 border-red-300'
            : 'bg-slate-100 text-slate-700 border-slate-300';

        const statusLabel =
          q.evalStatus === 'double' ? 'WRONG (2x)' : q.needsReview ? 'REVIEW' : q.evalStatus.toUpperCase();

        const buttonsHtml = letters
          .map((l) => {
            const active = q.detected === l;
            return `<button type="button" data-q="${q.qIndex}" data-opt="${l}" class="override-btn w-6 h-6 rounded-full text-[11px] font-semibold border ${
              active
                ? 'bg-blue-800 text-white border-blue-800'
                : 'bg-white text-slate-600 border-slate-300 hover:border-blue-600'
            }">${l.toLowerCase()}</button>`;
          })
          .join('');

        return `
          <div data-row-q="${q.qIndex}" class="q-review-row p-2.5 rounded-lg border ${
          q.qIndex === state.selectedQuestionIdx ? 'border-blue-600 bg-blue-50/40' : 'border-slate-200 bg-white'
        }">
            <div class="flex items-center justify-between gap-2 mb-1.5">
              <div class="flex items-center gap-2">
                <span class="text-xs font-bold text-slate-900 mono">Q${q.qNumber}</span>
                <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded border ${badgeClass}">${statusLabel}</span>
              </div>
              <div class="text-[11px] text-slate-500">Key: <strong class="text-slate-900">(${q.correctAns.toLowerCase()})</strong></div>
            </div>
            ${q.reason ? `<div class="text-[11px] text-amber-700 mb-1.5">${q.reason}</div>` : ''}
            <div class="flex items-center justify-between gap-1">
              <div class="flex items-center gap-1">${buttonsHtml}</div>
              <button type="button" data-q="${q.qIndex}" data-opt="" class="override-btn px-2 py-0.5 text-[10px] rounded border border-slate-300 text-slate-600 hover:bg-slate-100">Clear</button>
            </div>
          </div>`;
      })
      .join('');
  }

  function drawCanonicalOMRSheet(targetCanvas, options = {}) {
    const { fillSample = false } = options;
    const { w: CW, h: CH } = getCanonSize();
    targetCanvas.width = CW;
    targetCanvas.height = CH;
    const ctx = targetCanvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, CW, CH);

    if (state.config.templateMode === 'safalta50') {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(37.8, 64.4, 1330, 938);

      ctx.fillStyle = '#0f172a';
      ctx.font = '700 36px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.config.coachingName || 'सफलता एक्सप्रेस कोचिंग सेंटर', CW / 2, 130);

      ctx.fillStyle = '#334155';
      ctx.font = '500 18px Inter, sans-serif';
      ctx.fillText('ओलीपुर रोड, स्टेट बैंक के निकट, नजदीकी मार्केट - चाँदनी चौक, नरहट | For Class :- 1 to 12th', CW / 2, 170);

      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(37.8, 284);
      ctx.lineTo(1367.8, 284);
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = '600 17px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('NAME :- ________________________   CLASS :- _________   ROLL NO. :- ___________   DATE :- ___________', 70, 326);

      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      [364, 702.8, 1043].forEach((vx) => {
        ctx.beginPath();
        ctx.moveTo(vx, 375);
        ctx.lineTo(vx, 920);
        ctx.stroke();
      });

      ctx.font = '600 17px Inter, sans-serif';
      ctx.fillText('Total Marks :- _______________       Obtain Marks :- _______________       Teacher Sign :- _______________', 70, 972);
    } else {
      ctx.fillStyle = '#0f172a';
      const half = FID_SIZE / 2;
      [
        [FID_OFFSET, FID_OFFSET],
        [CW - FID_OFFSET, FID_OFFSET],
        [CW - FID_OFFSET, CH - FID_OFFSET],
        [FID_OFFSET, CH - FID_OFFSET]
      ].forEach(([fx, fy]) => ctx.fillRect(fx - half, fy - half, FID_SIZE, FID_SIZE));

      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.strokeRect(105, 45, CW - 210, 270);
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 28px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.config.coachingName || 'OMR ANSWER SHEET', CW / 2, 95);
    }

    const layout = getBubbleLayout();
    const key = state.answerKeys[state.activeSet] || [];

    layout.forEach((q, idx) => {
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 19px Inter, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${q.qNumber}.`, q.qNumX, q.cy);

      let simMark = null;
      let simDouble = null;
      let simFaint = false;
      if (fillSample) {
        if (idx === 4) {
          simMark = 'A';
          simDouble = 'C';
        } else if (idx === 9) {
          simMark = null;
        } else if (idx === 14) {
          simMark = key[idx] || 'B';
          simFaint = true;
        } else if (idx % 7 === 0) {
          simMark = key[idx] === 'A' ? 'B' : 'A';
        } else {
          simMark = key[idx] || 'A';
        }
      }

      q.bubbles.forEach((b) => {
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, b.r, 0, Math.PI * 2);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.fillStyle = '#334155';
        ctx.font = `500 ${Math.max(10, Math.round(b.r * 0.85))}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.letter.toLowerCase(), b.cx, b.cy + 0.5);

        if (fillSample && (b.letter === simMark || b.letter === simDouble)) {
          ctx.beginPath();
          ctx.arc(b.cx, b.cy, b.r * 0.88, 0, Math.PI * 2);
          ctx.fillStyle = simFaint ? 'rgba(15, 23, 42, 0.55)' : 'rgba(15, 23, 42, 0.92)';
          ctx.fill();
        }
      });
    });
  }

  function normalizeImageSize(img) {
    const maxDim = 1600;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return img;
    if (Math.max(w, h) <= maxDim) return img;
    const scale = maxDim / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  function handleImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Please select a valid image file (JPG, PNG, WEBP).', 'warning');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      processUploadedImage(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      const reader = new FileReader();
      reader.onload = (ev) => {
        const fallbackImg = new Image();
        fallbackImg.onload = () => processUploadedImage(fallbackImg);
        fallbackImg.onerror = () => showToast('Could not read this image. Please try JPG or PNG.', 'error');
        fallbackImg.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    };
    img.src = objUrl;
  }

  function processUploadedImage(img) {
    try {
      state.sourceImage = normalizeImageSize(img);
      state.scanResult = null;
      state.diagnostics = runPhotoDiagnostics(state.sourceImage);

      // Auto-rotate 90 deg if portrait uploaded for landscape Safalta 50Q sheet
      if (state.config.templateMode === 'safalta50' && state.sourceImage.height > state.sourceImage.width * 1.08) {
        rotateSourceCanvas(90);
        state.diagnostics.autoRotated90 = true;
      }

      autoDetectCorners(state.sourceImage);

      if (state.config.autoScanOnUpload) {
        runSelectedScanEngine();
      } else {
        state.viewMode = 'source';
        renderDiagnosticsBanner();
        renderScannerView();
        renderResultsSidebar();
        showToast('Photo loaded! Click "Scan & Evaluate" to check.', 'success');
      }
    } catch (err) {
      showToast('Photo check karne mein error aaya — dobara try karein.', 'error');
    }
  }

  function loadTestSamplePhoto() {
    const flat = document.createElement('canvas');
    drawCanonicalOMRSheet(flat, { fillSample: true });
    const { w: CW, h: CH } = getCanonSize();

    const photo = document.createElement('canvas');
    photo.width = 1280;
    photo.height = 960;
    const ctx = photo.getContext('2d');

    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, photo.width, photo.height);

    ctx.save();
    ctx.translate(640, 480);
    ctx.rotate(-0.14); // 8-degree tilted mobile photo test!
    ctx.scale(0.72, 0.72);
    ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
    ctx.shadowBlur = 20;
    ctx.drawImage(flat, -CW / 2, -CH / 2);
    ctx.restore();

    const img = new Image();
    img.onload = () => {
      state.studentName = 'Sample Student (8° Tilt)';
      state.rollNumber = '101';
      const nameEl = document.getElementById('inputStudentName');
      const rollEl = document.getElementById('inputRollNo');
      if (nameEl) nameEl.value = state.studentName;
      if (rollEl) rollEl.value = state.rollNumber;
      state.sourceImage = normalizeImageSize(img);
      state.diagnostics = runPhotoDiagnostics(state.sourceImage);
      autoDetectCorners(state.sourceImage);
      analyzeRectifiedSheet();
      showToast(`Sample Sheet Checked: ${state.scanResult.summary.score}/${state.scanResult.summary.maxScore}`, 'success');
    };
    img.src = photo.toDataURL('image/png');
  }

  function renderAnswerKeyEditor() {
    const grid = document.getElementById('answerKeyGrid');
    if (!grid) return;
    const isSafalta = state.config.templateMode === 'safalta50';
    const total = isSafalta ? 50 : state.config.totalQuestions;
    const optsCount = isSafalta ? 4 : state.config.optionsCount;
    const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, optsCount);
    const key = state.answerKeys[state.activeSet];

    let html = '';
    for (let i = 0; i < total; i++) {
      const current = key[i] || 'A';
      const bubbles = letters
        .map(
          (l) =>
            `<button type="button" data-kidx="${i}" data-kltr="${l}" class="key-bubble ${
              current === l ? 'active' : ''
            }">${l.toLowerCase()}</button>`
        )
        .join('');
      html += `
        <div class="flex items-center justify-between p-2 rounded border border-slate-200 bg-white">
          <span class="text-xs font-bold text-slate-700 mono w-8">${i + 1}.</span>
          <div class="flex items-center gap-1">${bubbles}</div>
        </div>`;
    }
    grid.innerHTML = html;
  }

  function renderGeneratorPreview() {
    const canvas = document.getElementById('generatorPreviewCanvas');
    if (!canvas) return;
    drawCanonicalOMRSheet(canvas, { fillSample: false });
  }

  function renderBatchResultsTable() {
    const tbody = document.getElementById('batchResultsBody');
    const statsEl = document.getElementById('batchStatsRow');
    if (!tbody || !statsEl) return;

    if (state.results.length === 0) {
      statsEl.innerHTML = '';
      tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-sm text-slate-500">No student sheets saved yet. Scan a sheet and click "Save to Results".</td></tr>`;
      return;
    }

    const scores = state.results.map((r) => r.score);
    const avg = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100;
    const highest = Math.max(...scores);
    const passCount = state.results.filter((r) => r.pct >= 33).length;

    statsEl.innerHTML = `
      <div class="p-3 rounded-lg bg-white border border-slate-200"><div class="text-xs text-slate-500">Total Checked</div><div class="text-xl font-bold mono">${state.results.length}</div></div>
      <div class="p-3 rounded-lg bg-white border border-slate-200"><div class="text-xs text-slate-500">Class Average</div><div class="text-xl font-bold mono">${avg}</div></div>
      <div class="p-3 rounded-lg bg-white border border-slate-200"><div class="text-xs text-slate-500">Highest Score</div><div class="text-xl font-bold text-emerald-700 mono">${highest}</div></div>
      <div class="p-3 rounded-lg bg-white border border-slate-200"><div class="text-xs text-slate-500">Pass Rate (&ge;33%)</div><div class="text-xl font-bold text-blue-800 mono">${Math.round((passCount / state.results.length) * 100)}%</div></div>
    `;

    tbody.innerHTML = state.results
      .map(
        (r, idx) => `
        <tr class="border-b border-slate-200 hover:bg-slate-50 text-xs">
          <td class="py-2.5 px-3 font-medium">${idx + 1}</td>
          <td class="py-2.5 px-3 font-semibold text-slate-900">${escapeHtml(r.studentName || 'Unnamed')}</td>
          <td class="py-2.5 px-3 mono">${escapeHtml(r.rollNumber || '-')}</td>
          <td class="py-2.5 px-3 mono">${r.set}</td>
          <td class="py-2.5 px-3 text-emerald-700 font-semibold mono">${r.correct}</td>
          <td class="py-2.5 px-3 text-red-600 font-semibold mono">${r.wrong}</td>
          <td class="py-2.5 px-3 text-slate-500 mono">${r.blank}</td>
          <td class="py-2.5 px-3 font-bold text-blue-900 mono">${r.score} / ${r.maxScore} (${r.pct}%)</td>
          <td class="py-2.5 px-3 text-right">
            <button type="button" data-del-res="${idx}" class="del-res-btn text-red-600 hover:underline font-medium">Delete</button>
          </td>
        </tr>`
      )
      .join('');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function exportCSV() {
    if (state.results.length === 0) {
      showToast('No results to export yet.', 'warning');
      return;
    }
    const headers = ['S.No', 'Student Name', 'Roll Number', 'Set', 'Correct', 'Wrong', 'Blank', 'Obtain Marks', 'Total Marks', 'Percentage', 'Timestamp'];
    const rows = state.results.map((r, i) => [
      i + 1,
      `"${(r.studentName || '').replace(/"/g, '""')}"`,
      `"${(r.rollNumber || '').replace(/"/g, '""')}"`,
      r.set,
      r.correct,
      r.wrong,
      r.blank,
      r.score,
      r.maxScore,
      `${r.pct}%`,
      `"${r.timestamp}"`
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Safalta_OMR_Results_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Excel CSV exported!', 'success');
  }

  function switchTab(tabName) {
    state.tab = tabName;
    ['scanner', 'key', 'generator', 'results'].forEach((t) => {
      const panel = document.getElementById(`panel-${t}`);
      const btn = document.getElementById(`tab-${t}`);
      if (panel) panel.classList.toggle('hidden', t !== tabName);
      if (btn) {
        btn.className =
          t === tabName
            ? 'px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-md bg-blue-800 text-white'
            : 'px-3.5 py-2 text-xs sm:text-sm font-medium rounded-md text-slate-600 hover:bg-slate-100';
      }
    });

    if (tabName === 'key') renderAnswerKeyEditor();
    if (tabName === 'generator') renderGeneratorPreview();
    if (tabName === 'results') renderBatchResultsTable();
  }

  function setupCanvasInteraction() {
    const canvas = document.getElementById('omrCanvas');
    if (!canvas) return;

    function getCanvasCoords(e) {
      const rect = canvas.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const clientY = e.touches ? e.touches[0].clientY : e.clientY;
      return {
        x: ((clientX - rect.left) / rect.width) * canvas.width,
        y: ((clientY - rect.top) / rect.height) * canvas.height
      };
    }

    function onStart(e) {
      if (!state.sourceImage) return;
      const pt = getCanvasCoords(e);

      if (state.viewMode === 'source') {
        const hitR = Math.max(26, canvas.width * 0.045);
        let closest = -1;
        let minDist = Infinity;
        state.corners.forEach((c, idx) => {
          const d = Math.hypot(c.x - pt.x, c.y - pt.y);
          if (d < hitR && d < minDist) {
            minDist = d;
            closest = idx;
          }
        });
        if (closest !== -1) {
          state.draggingCornerIdx = closest;
          e.preventDefault();
        }
      } else if (state.viewMode === 'rectified' && state.scanResult) {
        let hitQ = -1;
        state.scanResult.questions.forEach((q) => {
          q.bubbles.forEach((b) => {
            if (Math.hypot(b.cx - pt.x, b.cy - pt.y) <= b.r + 8) {
              hitQ = q.qIndex;
            }
          });
        });
        if (hitQ !== -1) {
          state.selectedQuestionIdx = hitQ;
          renderScannerView();
          renderResultsSidebar();
          const rowEl = document.querySelector(`[data-row-q="${hitQ}"]`);
          if (rowEl) rowEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }

    function onMove(e) {
      if (state.draggingCornerIdx === -1 || state.viewMode !== 'source') return;
      e.preventDefault();
      const pt = getCanvasCoords(e);
      state.corners[state.draggingCornerIdx] = {
        x: Math.max(0, Math.min(canvas.width, pt.x)),
        y: Math.max(0, Math.min(canvas.height, pt.y))
      };
      renderScannerView();
    }

    function onEnd() {
      state.draggingCornerIdx = -1;
    }

    canvas.addEventListener('mousedown', onStart);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onEnd);
    canvas.addEventListener('touchstart', onStart, { passive: false });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
  }

  function onId(id, event, handler) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(event, handler);
  }

  function bindControls() {
    ['scanner', 'key', 'generator', 'results'].forEach((t) => {
      onId(`tab-${t}`, 'click', () => switchTab(t));
    });

    const fileInput = document.getElementById('omrFileInput');
    onId('btnUploadOMR', 'click', () => {
      if (fileInput) fileInput.click();
    });
    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) handleImageFile(file);
        fileInput.value = '';
      });
    }

    // Drag & Drop support on canvas stage
    const stage = document.getElementById('canvasStage');
    if (stage) {
      stage.addEventListener('dragover', (e) => {
        e.preventDefault();
        stage.style.outline = '2px dashed #3b82f6';
      });
      stage.addEventListener('dragleave', () => {
        stage.style.outline = 'none';
      });
      stage.addEventListener('drop', (e) => {
        e.preventDefault();
        stage.style.outline = 'none';
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) handleImageFile(file);
      });
    }

    // Clipboard Paste (Ctrl+V) support
    window.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            handleImageFile(file);
            break;
          }
        }
      }
    });

    document.getElementById('btnTestSample').addEventListener('click', loadTestSamplePhoto);

    document.getElementById('btnRotateLeft').addEventListener('click', () => {
      if (!state.sourceImage) return showToast('Upload a photo first.', 'warning');
      rotateSourceCanvas(-90);
      autoDetectCorners(state.sourceImage);
      analyzeRectifiedSheet();
      showToast('Rotated 90° Left & re-checked!', 'success');
    });

    document.getElementById('btnRotateRight').addEventListener('click', () => {
      if (!state.sourceImage) return showToast('Upload a photo first.', 'warning');
      rotateSourceCanvas(90);
      autoDetectCorners(state.sourceImage);
      analyzeRectifiedSheet();
      showToast('Rotated 90° Right & re-checked!', 'success');
    });

    document.getElementById('btnAutoDetect').addEventListener('click', () => {
      if (!state.sourceImage) return showToast('Upload an image first.', 'warning');
      autoDetectCorners(state.sourceImage);
      state.viewMode = 'source';
      renderScannerView();
      showToast('Corners snapped to tilted OMR border!', 'success');
    });

    onId('btnScanNow', 'click', () => {
      if (!state.sourceImage) return showToast('Upload an OMR photo or click "Test Sample Sheet" first.', 'warning');
      runSelectedScanEngine();
    });

    const cfgEngine = document.getElementById('cfgScanEngine');
    if (cfgEngine) {
      cfgEngine.value = state.config.scanEngine || 'ai';
      cfgEngine.addEventListener('change', () => {
        state.config.scanEngine = cfgEngine.value;
        saveAppState();
      });
    }

    document.getElementById('btnViewSource').addEventListener('click', () => {
      state.viewMode = 'source';
      renderScannerView();
    });

    document.getElementById('btnViewRectified').addEventListener('click', () => {
      if (!state.sourceImage) return;
      warpToCanonical(state.diagnostics && state.diagnostics.autoBrightened);
      state.viewMode = 'rectified';
      renderScannerView();
    });

    onId('btnDownloadCard', 'click', () => {
      if (!state.scanResult) return showToast('Scan an OMR sheet first.', 'warning');
      const s = state.scanResult.summary;
      const name = (document.getElementById('inputStudentName')?.value || '').trim() || 'Student';
      const roll = (document.getElementById('inputRollNo')?.value || '').trim() || '-';
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 520;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.strokeStyle = '#1e40af';
      ctx.lineWidth = 6;
      ctx.strokeRect(18, 18, c.width - 36, c.height - 36);

      ctx.fillStyle = '#1e40af';
      ctx.fillRect(18, 18, c.width - 36, 96);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 28px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(state.config.coachingName || 'सफलता एक्सप्रेस कोचिंग सेंटर', c.width / 2, 66);
      ctx.font = '500 15px Inter, sans-serif';
      ctx.fillText('OFFICIAL OMR RESULT CARD', c.width / 2, 95);

      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.font = '600 20px Inter, sans-serif';
      ctx.fillText(`Student Name: ${name}`, 56, 168);
      ctx.fillText(`Roll No.: ${roll}    |    Set: ${state.activeSet}`, 56, 204);
      ctx.fillStyle = '#64748b';
      ctx.font = '500 15px Inter, sans-serif';
      ctx.fillText(`Date: ${new Date().toLocaleDateString()}`, 56, 236);

      // Score box
      ctx.fillStyle = '#eff6ff';
      ctx.fillRect(56, 268, 788, 110);
      ctx.strokeStyle = '#bfdbfe';
      ctx.lineWidth = 2;
      ctx.strokeRect(56, 268, 788, 110);
      ctx.fillStyle = '#1e3a8a';
      ctx.font = '700 42px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Obtain Marks: ${s.score} / ${s.maxScore}  (${s.pct}%)`, c.width / 2, 338);

      ctx.font = '600 18px Inter, sans-serif';
      ctx.fillStyle = '#059669';
      ctx.fillText(`Correct: ${s.correct}`, 210, 438);
      ctx.fillStyle = '#dc2626';
      ctx.fillText(`Wrong: ${s.wrong + s.doubleMarked}`, 450, 438);
      ctx.fillStyle = '#475569';
      ctx.fillText(`Blank: ${s.blank}`, 690, 438);

      const a = document.createElement('a');
      a.download = `Result_${name.replace(/[^a-zA-Z0-9]/g, '_')}_${roll}.png`;
      a.href = c.toDataURL('image/png');
      a.click();
      showToast('Student Score Card downloaded!', 'success');
    });

    onId('btnSaveResult', 'click', () => {
      if (!state.scanResult) return showToast('Scan an OMR sheet first.', 'warning');
      const s = state.scanResult.summary;
      const name = document.getElementById('inputStudentName').value.trim() || 'Student';
      const roll = document.getElementById('inputRollNo').value.trim() || '-';
      state.results.unshift({
        studentName: name,
        rollNumber: roll,
        set: state.activeSet,
        correct: s.correct,
        wrong: s.wrong + (state.config.doubleMarkInvalid ? s.doubleMarked : 0),
        blank: s.blank,
        score: s.score,
        maxScore: s.maxScore,
        pct: s.pct,
        timestamp: new Date().toLocaleString()
      });
      saveAppState();
      showToast(`Saved ${name}'s marks (${s.score}/${s.maxScore})!`, 'success');
    });

    document.querySelectorAll('.filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filterMode = btn.dataset.filter;
        document.querySelectorAll('.filter-pill').forEach((b) => {
          b.className =
            b.dataset.filter === state.filterMode
              ? 'filter-pill px-2.5 py-1 text-[11px] font-semibold rounded bg-blue-800 text-white'
              : 'filter-pill px-2.5 py-1 text-[11px] font-medium rounded bg-slate-100 text-slate-600 hover:bg-slate-200';
        });
        renderResultsSidebar();
      });
    });

    document.getElementById('questionReviewList').addEventListener('click', (e) => {
      const btn = e.target.closest('.override-btn');
      if (!btn) return;
      const qIdx = parseInt(btn.dataset.q, 10);
      const opt = btn.dataset.opt || null;
      overrideQuestionAnswer(qIdx, opt);
    });

    document.getElementById('answerKeyGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('.key-bubble');
      if (!btn) return;
      const idx = parseInt(btn.dataset.kidx, 10);
      const ltr = btn.dataset.kltr;
      state.answerKeys[state.activeSet][idx] = ltr;
      saveAppState();
      renderAnswerKeyEditor();
    });

    document.getElementById('btnApplyKeyString').addEventListener('click', () => {
      const raw = document.getElementById('inputKeyString').value.toUpperCase().replace(/[^A-E]/g, '');
      if (!raw.length) return showToast('Enter valid letters (a, b, c, d).', 'warning');
      for (let i = 0; i < raw.length && i < 200; i++) {
        state.answerKeys[state.activeSet][i] = raw[i];
      }
      saveAppState();
      renderAnswerKeyEditor();
      showToast(`Applied ${Math.min(raw.length, 50)} answers to Set ${state.activeSet}`, 'success');
    });

    const cfgTemplate = document.getElementById('cfgTemplateMode');
    const cfgTotal = document.getElementById('cfgTotalQuestions');
    const cfgCols = document.getElementById('cfgColumns');
    const cfgOpts = document.getElementById('cfgOptions');
    const cfgPos = document.getElementById('cfgMarksCorrect');
    const cfgSet = document.getElementById('cfgActiveSet');
    const cfgThresh = document.getElementById('cfgThreshold');
    const cfgCoaching = document.getElementById('cfgCoachingName');
    const cfgExam = document.getElementById('cfgExamTitle');

    cfgTemplate.value = state.config.templateMode;
    cfgTotal.value = state.config.totalQuestions;
    cfgCols.value = state.config.columns;
    cfgOpts.value = state.config.optionsCount;
    cfgPos.value = state.config.marksCorrect;
    cfgSet.value = state.activeSet;
    cfgThresh.value = Math.round(state.config.fillThreshold * 100);
    document.getElementById('threshValLabel').textContent = `${cfgThresh.value}%`;
    cfgCoaching.value = state.config.coachingName;
    cfgExam.value = state.config.examTitle;

    function toggleCustomFields() {
      const isSafalta = state.config.templateMode === 'safalta50';
      cfgTotal.disabled = isSafalta;
      cfgCols.disabled = isSafalta;
      cfgOpts.disabled = isSafalta;
      if (isSafalta) {
        cfgTotal.value = 50;
        cfgCols.value = 4;
        cfgOpts.value = 4;
      }
    }
    toggleCustomFields();

    function syncConfig() {
      state.config.templateMode = cfgTemplate.value;
      toggleCustomFields();
      state.config.totalQuestions = Math.max(5, Math.min(200, parseInt(cfgTotal.value, 10) || 50));
      state.config.columns = parseInt(cfgCols.value, 10) || 4;
      state.config.optionsCount = parseInt(cfgOpts.value, 10) || 4;
      state.config.marksCorrect = parseFloat(cfgPos.value) || 1;
      state.activeSet = cfgSet.value;
      state.config.fillThreshold = (parseInt(cfgThresh.value, 10) || 48) / 100;
      document.getElementById('threshValLabel').textContent = `${cfgThresh.value}%`;
      state.config.coachingName = cfgCoaching.value;
      state.config.examTitle = cfgExam.value;
      saveAppState();
      if (state.tab === 'key') renderAnswerKeyEditor();
      if (state.tab === 'generator') renderGeneratorPreview();
      if (state.scanResult) analyzeRectifiedSheet();
    }

    [cfgTemplate, cfgTotal, cfgCols, cfgOpts, cfgPos, cfgSet, cfgThresh, cfgCoaching, cfgExam].forEach((el) => {
      el.addEventListener('change', syncConfig);
    });
    cfgThresh.addEventListener('input', () => {
      document.getElementById('threshValLabel').textContent = `${cfgThresh.value}%`;
    });

    document.getElementById('btnDownloadOMR').addEventListener('click', () => {
      const c = document.createElement('canvas');
      drawCanonicalOMRSheet(c, { fillSample: false });
      const a = document.createElement('a');
      a.download = `Safalta_OMR_${state.config.templateMode}_Set${state.activeSet}.png`;
      a.href = c.toDataURL('image/png');
      a.click();
      showToast('OMR Sheet PNG downloaded!', 'success');
    });

    document.getElementById('btnPrintOMR').addEventListener('click', () => window.print());
    document.getElementById('btnExportCSV').addEventListener('click', exportCSV);
    document.getElementById('btnClearResults').addEventListener('click', () => {
      state.results = [];
      saveAppState();
      renderBatchResultsTable();
      showToast('All batch results cleared.', 'success');
    });

    document.getElementById('batchResultsBody').addEventListener('click', (e) => {
      const btn = e.target.closest('.del-res-btn');
      if (!btn) return;
      const idx = parseInt(btn.dataset.delRes, 10);
      state.results.splice(idx, 1);
      saveAppState();
      renderBatchResultsTable();
    });
  }

  function enableTamperProtection() {
    document.addEventListener('contextmenu', (e) => {
      if (!['INPUT', 'TEXTAREA'].includes(e.target.tagName)) e.preventDefault();
    });
    document.addEventListener('keydown', (e) => {
      const k = (e.key || '').toUpperCase();
      if (
        k === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ['I', 'J', 'C'].includes(k)) ||
        ((e.ctrlKey || e.metaKey) && ['U', 'S'].includes(k))
      ) {
        e.preventDefault();
      }
    });
  }

  function bootApp() {
    enableTamperProtection();
    initDefaultKeys();
    loadSavedState();
    bindControls();
    setupCanvasInteraction();
    renderScannerView();
    renderResultsSidebar();
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', bootApp);
  } else {
    bootApp();
  }
})();
