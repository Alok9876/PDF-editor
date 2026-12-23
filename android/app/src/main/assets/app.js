(() => {
  'use strict';

  // Configure PDF.js worker (bundled offline)
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  // Application State
  const state = {
    step: 1,
    fileName: 'document.pdf',
    originalPdfBytes: null, // Uint8Array
    pdfDocProxy: null,
    numPages: 0,
    currentPage: 1,
    zoom: 1.2,
    pagesData: new Map(), // pageNum -> { items: [], added: [] }
    selectedId: null,
    addTextMode: false,
    showAllBoxes: false,
    undoStack: [],
    redoStack: [],
    addedCounter: 1,
    currentViewport: null,
  };

  // DOM Elements
  const els = {
    stepBtns: [
      document.getElementById('step-btn-1'),
      document.getElementById('step-btn-2'),
      document.getElementById('step-btn-3'),
    ],
    views: {
      1: document.getElementById('view-upload'),
      2: document.getElementById('view-edit'),
      3: document.getElementById('view-download'),
    },
    fileBadge: document.getElementById('file-badge'),
    dropZone: document.getElementById('drop-zone'),
    fileInput: document.getElementById('pdf-file-input'),
    btnSamplePdf: document.getElementById('btn-sample-pdf'),

    // Toolbar
    btnPrevPage: document.getElementById('btn-prev-page'),
    btnNextPage: document.getElementById('btn-next-page'),
    pageNumInput: document.getElementById('page-num-input'),
    pageCountLabel: document.getElementById('page-count-label'),
    btnZoomOut: document.getElementById('btn-zoom-out'),
    btnZoomIn: document.getElementById('btn-zoom-in'),
    zoomLabel: document.getElementById('zoom-label'),
    btnAddTextMode: document.getElementById('btn-add-text-mode'),
    btnToggleBoxes: document.getElementById('btn-toggle-boxes'),
    btnUndo: document.getElementById('btn-undo'),
    btnRedo: document.getElementById('btn-redo'),
    editCountBadge: document.getElementById('edit-count-badge'),
    btnGoDownload: document.getElementById('btn-go-download'),

    // Left Sidebar
    findInput: document.getElementById('find-input'),
    replaceInput: document.getElementById('replace-input'),
    btnFindCount: document.getElementById('btn-find-count'),
    btnReplaceAll: document.getElementById('btn-replace-all'),
    findStatus: document.getElementById('find-status'),
    pageList: document.getElementById('page-list'),

    // Canvas Stage
    canvasStage: document.getElementById('canvas-stage'),
    stageHint: document.getElementById('stage-hint'),
    pageWrapper: document.getElementById('page-wrapper'),
    pdfCanvas: document.getElementById('pdf-canvas'),
    textOverlayLayer: document.getElementById('text-overlay-layer'),

    // Right Inspector
    inspectorEmpty: document.getElementById('inspector-empty'),
    inspectorPanel: document.getElementById('inspector-panel'),
    inspectorTypeBadge: document.getElementById('inspector-type-badge'),
    inspText: document.getElementById('insp-text'),
    inspFont: document.getElementById('insp-font'),
    inspSize: document.getElementById('insp-size'),
    inspBold: document.getElementById('insp-bold'),
    inspItalic: document.getElementById('insp-italic'),
    inspColor: document.getElementById('insp-color'),
    inspBgGroup: document.getElementById('insp-bg-group'),
    inspBgColor: document.getElementById('insp-bgcolor'),
    btnAutoBg: document.getElementById('btn-auto-bg'),
    inspDx: document.getElementById('insp-dx'),
    inspDy: document.getElementById('insp-dy'),
    btnResetItem: document.getElementById('btn-reset-item'),
    btnDeleteItem: document.getElementById('btn-delete-item'),

    // Step 3 Download
    sumPages: document.getElementById('sum-pages'),
    sumModified: document.getElementById('sum-modified'),
    sumDeleted: document.getElementById('sum-deleted'),
    sumAdded: document.getElementById('sum-added'),
    exportFilename: document.getElementById('export-filename'),
    btnBackToEdit: document.getElementById('btn-back-to-edit'),
    btnDownloadPdf: document.getElementById('btn-download-pdf'),
    downloadStatus: document.getElementById('download-status'),
    btnUploadAnother: document.getElementById('btn-upload-another'),
  };

  // ---------------- Navigation / 3-Step Stepper ----------------
  function goToStep(stepNum) {
    if (stepNum > 1 && !state.pdfDocProxy) return;
    state.step = stepNum;

    Object.entries(els.views).forEach(([k, el]) => {
      el.classList.toggle('active', Number(k) === stepNum);
    });

    els.stepBtns.forEach((btn, idx) => {
      const s = idx + 1;
      btn.classList.toggle('active', s === stepNum);
      btn.classList.toggle('done', s < stepNum && Boolean(state.pdfDocProxy));
      btn.disabled = s > 1 && !state.pdfDocProxy;
    });

    if (stepNum === 3) {
      updateDownloadSummary();
    }
  }

  els.stepBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      goToStep(Number(btn.dataset.step));
    });
  });

  // ---------------- Step 1: Upload & Sample PDF ----------------
  els.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) loadPdfFile(file);
    e.target.value = '';
  });

  els.dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    els.dropZone.classList.add('dragover');
  });

  els.dropZone.addEventListener('dragleave', () => {
    els.dropZone.classList.remove('dragover');
  });

  els.dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    els.dropZone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) {
      loadPdfFile(file);
    }
  });

  els.btnSamplePdf.addEventListener('click', async () => {
    const pdfDoc = await PDFLib.PDFDocument.create();
    const helvetica = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);
    const helveticaBold = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const times = await pdfDoc.embedFont(PDFLib.StandardFonts.TimesRoman);

    const p1 = pdfDoc.addPage([612, 792]);
    p1.drawText('Sample Editable Document', { x: 54, y: 720, size: 24, font: helveticaBold, color: PDFLib.rgb(0.1, 0.2, 0.45) });
    p1.drawText('Click any text on this page to edit it directly!', { x: 54, y: 690, size: 13, font: helvetica, color: PDFLib.rgb(0.3, 0.35, 0.4) });
    p1.drawText('Invoice #2026-001', { x: 54, y: 640, size: 14, font: helveticaBold });
    p1.drawText('Client Name: Acme Corporation', { x: 54, y: 618, size: 12, font: helvetica });
    p1.drawText('Billing Date: December 17, 2026', { x: 54, y: 598, size: 12, font: helvetica });
    p1.drawText('Amount Due: $1,250.00', { x: 54, y: 578, size: 12, font: helveticaBold });
    p1.drawText('Notes: You can edit every single line, change fonts, colors, or use Find & Replace.', { x: 54, y: 530, size: 11, font: times });

    const p2 = pdfDoc.addPage([612, 792]);
    p2.drawText('Page 2 — Terms & Summary', { x: 54, y: 720, size: 20, font: helveticaBold });
    p2.drawText('All edits are processed 100% locally in your browser with no limits.', { x: 54, y: 685, size: 12, font: helvetica });
    p2.drawText('Thank you for using PDFCraft!', { x: 54, y: 650, size: 12, font: times });

    const bytes = await pdfDoc.save();
    await loadPdfBytes(bytes, 'sample-document.pdf');
  });

  async function loadPdfFile(file) {
    const buf = await file.arrayBuffer();
    await loadPdfBytes(new Uint8Array(buf), file.name);
  }

  async function loadPdfBytes(uint8Bytes, fileName) {
    state.originalPdfBytes = uint8Bytes;
    state.fileName = fileName;
    state.pagesData.clear();
    state.selectedId = null;
    state.undoStack = [];
    state.redoStack = [];
    state.currentPage = 1;
    state.addTextMode = false;
    els.btnAddTextMode.classList.remove('active');
    els.canvasStage.classList.remove('add-mode');

    const loadingTask = pdfjsLib.getDocument({ data: uint8Bytes.slice() });
    state.pdfDocProxy = await loadingTask.promise;
    state.numPages = state.pdfDocProxy.numPages;

    // Pre-extract text for all pages so Find & Replace works across the whole PDF
    for (let p = 1; p <= state.numPages; p++) {
      await extractPageText(p);
    }

    els.fileBadge.textContent = `${fileName} (${state.numPages} pg)`;
    els.fileBadge.classList.remove('hidden');
    els.pageCountLabel.textContent = String(state.numPages);
    els.pageNumInput.max = String(state.numPages);
    els.pageNumInput.value = '1';

    const baseName = fileName.replace(/\.pdf$/i, '');
    els.exportFilename.value = `${baseName}-edited.pdf`;

    goToStep(2);

    // Auto-fit initial zoom to mobile viewport width so pages render cleanly on phones
    if (window.innerWidth < 768) {
      const firstPage = await state.pdfDocProxy.getPage(1);
      const baseVp = firstPage.getViewport({ scale: 1 });
      const availWidth = Math.max(260, window.innerWidth - 32);
      state.zoom = Math.max(0.5, Math.min(1.2, Number((availWidth / baseVp.width).toFixed(2))));
    }

    renderPageList();
    await renderCurrentPage();
    updateUndoRedoButtons();
    updateEditCountBadge();
    syncInspector();
  }

  // Android native integration hooks
  window.handleAndroidBack = () => {
    if (state.step > 1) {
      goToStep(state.step - 1);
      return true;
    }
    return false;
  };

  window.loadPdfFromAndroid = async (base64, fileName) => {
    const binStr = atob(base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    await loadPdfBytes(bytes, fileName || 'document.pdf');
  };

  function detectFontMeta(fontName, styles) {
    const styleObj = styles?.[fontName];
    const familyStr = `${fontName || ''} ${styleObj?.fontFamily || ''}`.toLowerCase();
    let fontFamily = 'Helvetica';
    if (familyStr.includes('courier') || familyStr.includes('mono') || familyStr.includes('consol')) {
      fontFamily = 'Courier';
    } else if (familyStr.includes('times') || familyStr.includes('serif') || familyStr.includes('georgia')) {
      fontFamily = 'TimesRoman';
    }
    const bold = /bold|black|heavy|semibold/.test(familyStr);
    const italic = /italic|oblique/.test(familyStr);
    return { fontFamily, bold, italic };
  }

  async function extractPageText(pageNum) {
    if (state.pagesData.has(pageNum)) return state.pagesData.get(pageNum);
    const page = await state.pdfDocProxy.getPage(pageNum);
    const textContent = await page.getTextContent();
    const items = [];

    textContent.items.forEach((item, idx) => {
      if (!item.str || !item.str.trim()) return;
      const t = item.transform; // [a, b, c, d, e, f]
      const fontSize = Math.hypot(t[2], t[3]) || Math.hypot(t[0], t[1]) || 12;
      const meta = detectFontMeta(item.fontName, textContent.styles);

      items.push({
        id: `p${pageNum}-i${idx}`,
        isAdded: false,
        origText: item.str,
        text: item.str,
        transform: t,
        origX: t[4],
        origY: t[5],
        origWidth: Math.max(item.width || fontSize * item.str.length * 0.5, 4),
        origFontSize: fontSize,
        fontSize: Number(fontSize.toFixed(1)),
        origFontFamily: meta.fontFamily,
        fontFamily: meta.fontFamily,
        origBold: meta.bold,
        bold: meta.bold,
        origItalic: meta.italic,
        italic: meta.italic,
        color: '#000000',
        bgColor: null, // sampled on render
        dx: 0,
        dy: 0,
        deleted: false,
      });
    });

    const data = { items, added: [] };
    state.pagesData.set(pageNum, data);
    return data;
  }

  function isItemModified(rec) {
    if (rec.isAdded) return !rec.deleted;
    return (
      rec.deleted ||
      rec.text !== rec.origText ||
      rec.dx !== 0 ||
      rec.dy !== 0 ||
      Math.abs(rec.fontSize - rec.origFontSize) > 0.05 ||
      rec.color !== '#000000' ||
      rec.fontFamily !== rec.origFontFamily ||
      rec.bold !== rec.origBold ||
      rec.italic !== rec.origItalic
    );
  }

  function getAllRecordsOnPage(pageNum) {
    const data = state.pagesData.get(pageNum);
    if (!data) return [];
    return [...data.items, ...data.added];
  }

  function findRecordById(id) {
    if (!id) return null;
    for (const [pageNum, data] of state.pagesData.entries()) {
      const found = data.items.find((x) => x.id === id) || data.added.find((x) => x.id === id);
      if (found) return { record: found, pageNum };
    }
    return null;
  }

  // ---------------- Undo / Redo ----------------
  function captureSnapshot() {
    const snap = [];
    for (const [pageNum, data] of state.pagesData.entries()) {
      const modItems = data.items
        .filter((it) => isItemModified(it))
        .map((it) => ({
          id: it.id,
          text: it.text,
          fontSize: it.fontSize,
          fontFamily: it.fontFamily,
          bold: it.bold,
          italic: it.italic,
          color: it.color,
          bgColor: it.bgColor,
          dx: it.dx,
          dy: it.dy,
          deleted: it.deleted,
        }));
      const addedCopy = data.added.map((a) => ({ ...a }));
      snap.push({ pageNum, modItems, addedCopy });
    }
    return JSON.stringify(snap);
  }

  function pushUndo() {
    state.undoStack.push(captureSnapshot());
    if (state.undoStack.length > 60) state.undoStack.shift();
    state.redoStack = [];
    updateUndoRedoButtons();
  }

  function restoreSnapshot(snapJson) {
    const snap = JSON.parse(snapJson);
    const byPage = new Map(snap.map((s) => [s.pageNum, s]));
    for (const [pageNum, data] of state.pagesData.entries()) {
      const pageSnap = byPage.get(pageNum);
      const modMap = new Map((pageSnap?.modItems || []).map((m) => [m.id, m]));
      data.items.forEach((it) => {
        const m = modMap.get(it.id);
        if (m) {
          Object.assign(it, m);
        } else {
          resetRecordToOriginal(it);
        }
      });
      data.added = (pageSnap?.addedCopy || []).map((a) => ({ ...a }));
    }
    updateEditCountBadge();
    renderPageList();
    renderOverlayItems();
    syncInspector();
  }

  function resetRecordToOriginal(it) {
    it.text = it.origText;
    it.fontSize = Number(it.origFontSize.toFixed(1));
    it.fontFamily = it.origFontFamily;
    it.bold = it.origBold;
    it.italic = it.origItalic;
    it.color = '#000000';
    it.dx = 0;
    it.dy = 0;
    it.deleted = false;
  }

  function updateUndoRedoButtons() {
    els.btnUndo.disabled = state.undoStack.length === 0;
    els.btnRedo.disabled = state.redoStack.length === 0;
  }

  els.btnUndo.addEventListener('click', () => {
    if (!state.undoStack.length) return;
    state.redoStack.push(captureSnapshot());
    restoreSnapshot(state.undoStack.pop());
    updateUndoRedoButtons();
  });

  els.btnRedo.addEventListener('click', () => {
    if (!state.redoStack.length) return;
    state.undoStack.push(captureSnapshot());
    restoreSnapshot(state.redoStack.pop());
    updateUndoRedoButtons();
  });

  document.addEventListener('keydown', (e) => {
    if (state.step !== 2) return;
    const tag = document.activeElement?.tagName;
    const isEditing = tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable;
    if (!isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      els.btnUndo.click();
    } else if (!isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      els.btnRedo.click();
    }
  });

  // ---------------- Step 2: Rendering Page & Text Layer ----------------
  async function renderCurrentPage() {
    if (!state.pdfDocProxy) return;
    const page = await state.pdfDocProxy.getPage(state.currentPage);
    const viewport = page.getViewport({ scale: state.zoom });
    state.currentViewport = viewport;

    const canvas = els.pdfCanvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    els.pageWrapper.style.width = `${viewport.width}px`;
    els.pageWrapper.style.height = `${viewport.height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    await page.render({ canvasContext: ctx, viewport }).promise;

    els.pageNumInput.value = String(state.currentPage);
    els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`;
    els.btnPrevPage.disabled = state.currentPage <= 1;
    els.btnNextPage.disabled = state.currentPage >= state.numPages;

    renderOverlayItems();
  }

  function sampleCanvasBgHex(cssX, cssY) {
    const canvas = els.pdfCanvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const dpr = window.devicePixelRatio || 1;
    const px = Math.max(0, Math.min(canvas.width - 1, Math.round(cssX * dpr)));
    const py = Math.max(0, Math.min(canvas.height - 1, Math.round(cssY * dpr)));
    const data = ctx.getImageData(px, py, 1, 1).data;
    return rgbToHex(data[0], data[1], data[2]);
  }

  function rgbToHex(r, g, b) {
    return (
      '#' +
      [r, g, b]
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
    );
  }

  function hexToRgbNorm(hex) {
    const clean = (hex || '#000000').replace('#', '');
    const num = parseInt(clean, 16);
    return {
      r: ((num >> 16) & 255) / 255,
      g: ((num >> 8) & 255) / 255,
      b: (num & 255) / 255,
    };
  }

  function cssFontFamily(fam) {
    if (fam === 'Courier') return '"Courier New", Courier, monospace';
    if (fam === 'TimesRoman') return '"Times New Roman", Times, serif';
    return 'Helvetica, Arial, sans-serif';
  }

  function renderOverlayItems() {
    const layer = els.textOverlayLayer;
    layer.innerHTML = '';
    layer.classList.toggle('show-all-boxes', state.showAllBoxes);

    const viewport = state.currentViewport;
    if (!viewport) return;

    const records = getAllRecordsOnPage(state.currentPage);
    records.forEach((rec) => {
      if (rec.isAdded && rec.deleted) return;

      const div = document.createElement('div');
      div.className = 'pdf-text-item';
      div.dataset.id = rec.id;

      let leftPx, topPx, fontSizePx, minWidthPx;

      if (!rec.isAdded) {
        const tx = pdfjsLib.Util.transform(viewport.transform, rec.transform);
        fontSizePx = (Math.hypot(tx[2], tx[3]) || rec.origFontSize * state.zoom);
        leftPx = tx[4] + rec.dx * state.zoom;
        topPx = tx[5] - fontSizePx * 0.85 - rec.dy * state.zoom;
        minWidthPx = rec.origWidth * state.zoom;

        if (!rec.bgColor) {
          rec.bgColor = sampleCanvasBgHex(Math.max(1, tx[4] - 2), Math.max(1, tx[5] - fontSizePx * 0.9));
        }

        const modified = isItemModified(rec);
        if (modified) {
          div.classList.add('modified');
          div.style.backgroundColor = rec.bgColor || '#ffffff';
          div.style.color = rec.deleted ? 'transparent' : rec.color;
          div.textContent = rec.deleted ? '' : rec.text;
        } else {
          // Transparent overlay over crisp canvas text until edited
          div.style.color = 'transparent';
          div.textContent = rec.text;
        }

        if (rec.deleted) {
          div.classList.add('deleted');
        }

        div.style.left = `${leftPx}px`;
        div.style.top = `${topPx}px`;
        div.style.minWidth = `${minWidthPx}px`;
        div.style.height = `${fontSizePx * 1.18}px`;
        div.style.fontSize = `${rec.fontSize * state.zoom}px`;
      } else {
        const [vx, vy] = viewport.convertToViewportPoint(rec.origX + rec.dx, rec.origY + rec.dy);
        fontSizePx = rec.fontSize * state.zoom;
        leftPx = vx;
        topPx = vy - fontSizePx * 0.85;
        div.style.left = `${leftPx}px`;
        div.style.top = `${topPx}px`;
        div.style.fontSize = `${fontSizePx}px`;
        div.style.color = rec.color;
        div.textContent = rec.text;
      }

      div.style.fontFamily = cssFontFamily(rec.fontFamily);
      div.style.fontWeight = rec.bold ? '700' : '400';
      div.style.fontStyle = rec.italic ? 'italic' : 'normal';

      if (rec.id === state.selectedId) {
        div.classList.add('selected');
      }

      // Click to select; double-click to inline edit right on the page
      div.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.addTextMode) return;
        selectRecord(rec.id);
      });

      div.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (state.addTextMode || rec.deleted) return;
        startInlineEdit(div, rec);
      });

      layer.appendChild(div);
    });
  }

  function startInlineEdit(div, rec) {
    selectRecord(rec.id);
    div.classList.add('inline-editing');
    div.contentEditable = 'true';
    div.style.color = rec.color;
    div.textContent = rec.text;
    div.focus();

    // Select all text inside
    const range = document.createRange();
    range.selectNodeContents(div);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    const beforeText = rec.text;

    const finish = () => {
      div.contentEditable = 'false';
      div.classList.remove('inline-editing');
      const newVal = div.textContent;
      if (newVal !== beforeText) {
        pushUndo();
        rec.text = newVal;
        updateEditCountBadge();
        renderPageList();
      }
      renderOverlayItems();
      syncInspector();
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        div.blur();
      } else if (ev.key === 'Escape') {
        div.textContent = beforeText;
        div.blur();
      }
    };

    div.addEventListener('keydown', onKeyDown);
    div.addEventListener('blur', () => {
      div.removeEventListener('keydown', onKeyDown);
      finish();
    }, { once: true });
  }

  // Click empty area on page to deselect OR add new text
  els.textOverlayLayer.addEventListener('click', (e) => {
    if (state.addTextMode && state.currentViewport) {
      const rect = els.textOverlayLayer.getBoundingClientRect();
      const cssX = e.clientX - rect.left;
      const cssY = e.clientY - rect.top;
      const [pdfX, pdfY] = state.currentViewport.convertToPdfPoint(cssX, cssY + 12 * state.zoom);

      pushUndo();
      const newRec = {
        id: `added-${state.addedCounter++}`,
        isAdded: true,
        text: 'New Text',
        origX: pdfX,
        origY: pdfY,
        fontSize: 14,
        fontFamily: 'Helvetica',
        bold: false,
        italic: false,
        color: '#000000',
        dx: 0,
        dy: 0,
        deleted: false,
      };
      state.pagesData.get(state.currentPage).added.push(newRec);
      state.addTextMode = false;
      els.btnAddTextMode.classList.remove('active');
      els.canvasStage.classList.remove('add-mode');
      els.stageHint.textContent = 'Click any text on the PDF to edit it directly.';

      state.selectedId = newRec.id;
      updateEditCountBadge();
      renderPageList();
      renderOverlayItems();
      syncInspector();
      els.inspText.focus();
      els.inspText.select();
      return;
    }

    if (e.target === els.textOverlayLayer) {
      state.selectedId = null;
      renderOverlayItems();
      syncInspector();
    }
  });

  function selectRecord(id) {
    state.selectedId = id;
    renderOverlayItems();
    syncInspector();
  }

  // ---------------- Right Inspector ----------------
  function syncInspector() {
    const found = findRecordById(state.selectedId);
    if (!found) {
      els.inspectorEmpty.classList.remove('hidden');
      els.inspectorPanel.classList.add('hidden');
      return;
    }

    const { record } = found;
    els.inspectorEmpty.classList.add('hidden');
    els.inspectorPanel.classList.remove('hidden');

    if (record.isAdded) {
      els.inspectorTypeBadge.textContent = 'Added';
      els.inspectorTypeBadge.className = 'badge added';
      els.inspBgGroup.classList.add('hidden');
      els.btnResetItem.classList.add('hidden');
    } else {
      els.inspectorTypeBadge.textContent = isItemModified(record) ? 'Edited' : 'Original';
      els.inspectorTypeBadge.className = isItemModified(record) ? 'badge edited' : 'badge';
      els.inspBgGroup.classList.remove('hidden');
      els.btnResetItem.classList.remove('hidden');
    }

    els.inspText.value = record.text;
    els.inspFont.value = record.fontFamily;
    els.inspSize.value = record.fontSize;
    els.inspBold.classList.toggle('active', record.bold);
    els.inspItalic.classList.toggle('active', record.italic);
    els.inspColor.value = record.color;
    els.inspBgColor.value = record.bgColor || '#ffffff';
    els.inspDx.value = record.dx;
    els.inspDy.value = record.dy;
    els.btnDeleteItem.textContent = record.deleted ? 'Restore Text' : 'Delete Text';
  }

  function applyInspectorChange(mutator) {
    const found = findRecordById(state.selectedId);
    if (!found) return;
    pushUndo();
    mutator(found.record);
    updateEditCountBadge();
    renderPageList();
    renderOverlayItems();
    syncInspector();
  }

  let textDebounceSnapshot = false;
  els.inspText.addEventListener('focus', () => { textDebounceSnapshot = false; });
  els.inspText.addEventListener('input', () => {
    const found = findRecordById(state.selectedId);
    if (!found) return;
    if (!textDebounceSnapshot) {
      pushUndo();
      textDebounceSnapshot = true;
    }
    found.record.text = els.inspText.value;
    updateEditCountBadge();
    renderPageList();
    renderOverlayItems();
  });

  els.inspFont.addEventListener('change', () => {
    applyInspectorChange((r) => { r.fontFamily = els.inspFont.value; });
  });

  els.inspSize.addEventListener('change', () => {
    const val = Math.max(4, Math.min(144, parseFloat(els.inspSize.value) || 12));
    applyInspectorChange((r) => { r.fontSize = val; });
  });

  els.inspBold.addEventListener('click', () => {
    applyInspectorChange((r) => { r.bold = !r.bold; });
  });

  els.inspItalic.addEventListener('click', () => {
    applyInspectorChange((r) => { r.italic = !r.italic; });
  });

  els.inspColor.addEventListener('input', () => {
    applyInspectorChange((r) => { r.color = els.inspColor.value; });
  });

  els.inspBgColor.addEventListener('input', () => {
    applyInspectorChange((r) => { r.bgColor = els.inspBgColor.value; });
  });

  els.btnAutoBg.addEventListener('click', () => {
    const found = findRecordById(state.selectedId);
    if (!found || found.record.isAdded || !state.currentViewport) return;
    const tx = pdfjsLib.Util.transform(state.currentViewport.transform, found.record.transform);
    const fontSizePx = Math.hypot(tx[2], tx[3]) || found.record.origFontSize * state.zoom;
    const sampled = sampleCanvasBgHex(Math.max(1, tx[4] - 2), Math.max(1, tx[5] - fontSizePx * 0.9));
    applyInspectorChange((r) => { r.bgColor = sampled; });
  });

  els.inspDx.addEventListener('change', () => {
    applyInspectorChange((r) => { r.dx = parseFloat(els.inspDx.value) || 0; });
  });

  els.inspDy.addEventListener('change', () => {
    applyInspectorChange((r) => { r.dy = parseFloat(els.inspDy.value) || 0; });
  });

  els.btnResetItem.addEventListener('click', () => {
    applyInspectorChange((r) => { if (!r.isAdded) resetRecordToOriginal(r); });
  });

  els.btnDeleteItem.addEventListener('click', () => {
    applyInspectorChange((r) => { r.deleted = !r.deleted; });
  });

  // ---------------- Toolbar & Sidebar Controls ----------------
  els.btnPrevPage.addEventListener('click', async () => {
    if (state.currentPage > 1) {
      state.currentPage--;
      state.selectedId = null;
      renderPageList();
      await renderCurrentPage();
      syncInspector();
    }
  });

  els.btnNextPage.addEventListener('click', async () => {
    if (state.currentPage < state.numPages) {
      state.currentPage++;
      state.selectedId = null;
      renderPageList();
      await renderCurrentPage();
      syncInspector();
    }
  });

  els.pageNumInput.addEventListener('change', async () => {
    const p = Math.max(1, Math.min(state.numPages, parseInt(els.pageNumInput.value, 10) || 1));
    state.currentPage = p;
    state.selectedId = null;
    renderPageList();
    await renderCurrentPage();
    syncInspector();
  });

  els.btnZoomIn.addEventListener('click', async () => {
    state.zoom = Math.min(2.4, Number((state.zoom + 0.15).toFixed(2)));
    await renderCurrentPage();
  });

  els.btnZoomOut.addEventListener('click', async () => {
    state.zoom = Math.max(0.5, Number((state.zoom - 0.15).toFixed(2)));
    await renderCurrentPage();
  });

  els.btnAddTextMode.addEventListener('click', () => {
    state.addTextMode = !state.addTextMode;
    els.btnAddTextMode.classList.toggle('active', state.addTextMode);
    els.canvasStage.classList.toggle('add-mode', state.addTextMode);
    els.stageHint.textContent = state.addTextMode
      ? 'Click anywhere on the PDF page to place a new text box.'
      : 'Click any text on the PDF to edit it directly.';
  });

  els.btnToggleBoxes.addEventListener('click', () => {
    state.showAllBoxes = !state.showAllBoxes;
    els.btnToggleBoxes.classList.toggle('active', state.showAllBoxes);
    els.textOverlayLayer.classList.toggle('show-all-boxes', state.showAllBoxes);
  });

  els.btnGoDownload.addEventListener('click', () => goToStep(3));
  els.btnBackToEdit.addEventListener('click', () => goToStep(2));
  els.btnUploadAnother.addEventListener('click', () => goToStep(1));

  function renderPageList() {
    els.pageList.innerHTML = '';
    for (let p = 1; p <= state.numPages; p++) {
      const data = state.pagesData.get(p);
      const editsOnPage = data
        ? data.items.filter((i) => isItemModified(i)).length + data.added.filter((a) => !a.deleted).length
        : 0;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `page-item-btn ${p === state.currentPage ? 'active' : ''}`;
      btn.innerHTML = `<span>Page ${p}</span><span class="page-item-edits">${editsOnPage ? `${editsOnPage} edit${editsOnPage > 1 ? 's' : ''}` : ''}</span>`;
      btn.addEventListener('click', async () => {
        state.currentPage = p;
        state.selectedId = null;
        renderPageList();
        await renderCurrentPage();
        syncInspector();
      });
      els.pageList.appendChild(btn);
    }
  }

  function updateEditCountBadge() {
    let total = 0;
    for (const data of state.pagesData.values()) {
      total += data.items.filter((i) => isItemModified(i)).length;
      total += data.added.filter((a) => !a.deleted).length;
    }
    els.editCountBadge.textContent = `${total} edit${total === 1 ? '' : 's'}`;
  }

  // ---------------- Find & Replace Across Entire PDF ----------------
  els.btnFindCount.addEventListener('click', () => {
    const query = els.findInput.value;
    if (!query) {
      els.findStatus.textContent = 'Enter text to find.';
      return;
    }
    let matches = 0;
    for (const data of state.pagesData.values()) {
      [...data.items, ...data.added].forEach((r) => {
        if (!r.deleted && r.text.includes(query)) matches++;
      });
    }
    els.findStatus.textContent = `Found in ${matches} text block${matches === 1 ? '' : 's'}.`;
  });

  els.btnReplaceAll.addEventListener('click', () => {
    const query = els.findInput.value;
    const replacement = els.replaceInput.value;
    if (!query) {
      els.findStatus.textContent = 'Enter text to find.';
      return;
    }
    let count = 0;
    pushUndo();
    for (const data of state.pagesData.values()) {
      [...data.items, ...data.added].forEach((r) => {
        if (!r.deleted && r.text.includes(query)) {
          r.text = r.text.split(query).join(replacement);
          if (!r.bgColor) r.bgColor = '#ffffff';
          count++;
        }
      });
    }
    if (count === 0) {
      state.undoStack.pop();
    }
    els.findStatus.textContent = `Replaced in ${count} text block${count === 1 ? '' : 's'}.`;
    updateUndoRedoButtons();
    updateEditCountBadge();
    renderPageList();
    renderOverlayItems();
    syncInspector();
  });

  // ---------------- Step 3: Export & Download with pdf-lib ----------------
  function updateDownloadSummary() {
    let modified = 0;
    let deleted = 0;
    let added = 0;
    for (const data of state.pagesData.values()) {
      data.items.forEach((it) => {
        if (it.deleted) deleted++;
        else if (isItemModified(it)) modified++;
      });
      data.added.forEach((a) => {
        if (!a.deleted) added++;
      });
    }
    els.sumPages.textContent = String(state.numPages);
    els.sumModified.textContent = String(modified);
    els.sumDeleted.textContent = String(deleted);
    els.sumAdded.textContent = String(added);
    els.downloadStatus.classList.add('hidden');
  }

  function resolveStandardFont(family, bold, italic) {
    const SF = PDFLib.StandardFonts;
    if (family === 'TimesRoman') {
      if (bold && italic) return SF.TimesRomanBoldItalic;
      if (bold) return SF.TimesRomanBold;
      if (italic) return SF.TimesRomanItalic;
      return SF.TimesRoman;
    }
    if (family === 'Courier') {
      if (bold && italic) return SF.CourierBoldOblique;
      if (bold) return SF.CourierBold;
      if (italic) return SF.CourierOblique;
      return SF.Courier;
    }
    if (bold && italic) return SF.HelveticaBoldOblique;
    if (bold) return SF.HelveticaBold;
    if (italic) return SF.HelveticaOblique;
    return SF.Helvetica;
  }

  function sanitizeWinAnsi(str) {
    // Standard PDF fonts use WinAnsi encoding; replace unsupported characters safely
    return (str || '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
  }

  els.btnDownloadPdf.addEventListener('click', async () => {
    if (!state.originalPdfBytes) return;
    els.btnDownloadPdf.disabled = true;
    els.btnDownloadPdf.textContent = 'Generating PDF...';
    els.downloadStatus.classList.add('hidden');

    try {
      const pdfDoc = await PDFLib.PDFDocument.load(state.originalPdfBytes.slice(), {
        ignoreEncryption: true,
      });
      const pages = pdfDoc.getPages();
      const fontCache = new Map();

      async function getFont(family, bold, italic) {
        const key = `${family}-${bold}-${italic}`;
        if (!fontCache.has(key)) {
          fontCache.set(key, await pdfDoc.embedFont(resolveStandardFont(family, bold, italic)));
        }
        return fontCache.get(key);
      }

      for (let p = 1; p <= pages.length; p++) {
        const data = state.pagesData.get(p);
        if (!data) continue;
        const page = pages[p - 1];

        // 1. Cover & redraw modified/deleted original items
        for (const rec of data.items) {
          if (!isItemModified(rec)) continue;

          const bgNorm = hexToRgbNorm(rec.bgColor || '#ffffff');
          page.drawRectangle({
            x: rec.origX - 1.5,
            y: rec.origY - rec.origFontSize * 0.25,
            width: rec.origWidth + 3,
            height: rec.origFontSize * 1.18,
            color: PDFLib.rgb(bgNorm.r, bgNorm.g, bgNorm.b),
          });

          if (!rec.deleted && rec.text) {
            const font = await getFont(rec.fontFamily, rec.bold, rec.italic);
            const fgNorm = hexToRgbNorm(rec.color);
            page.drawText(sanitizeWinAnsi(rec.text), {
              x: rec.origX + rec.dx,
              y: rec.origY + rec.dy,
              size: rec.fontSize,
              font,
              color: PDFLib.rgb(fgNorm.r, fgNorm.g, fgNorm.b),
            });
          }
        }

        // 2. Draw newly added text items
        for (const rec of data.added) {
          if (rec.deleted || !rec.text) continue;
          const font = await getFont(rec.fontFamily, rec.bold, rec.italic);
          const fgNorm = hexToRgbNorm(rec.color);
          page.drawText(sanitizeWinAnsi(rec.text), {
            x: rec.origX + rec.dx,
            y: rec.origY + rec.dy,
            size: rec.fontSize,
            font,
            color: PDFLib.rgb(fgNorm.r, fgNorm.g, fgNorm.b),
          });
        }
      }

      const outBytes = await pdfDoc.save();

      let outName = (els.exportFilename.value || 'edited-document.pdf').trim();
      if (!outName.toLowerCase().endsWith('.pdf')) outName += '.pdf';

      if (window.AndroidBridge && typeof window.AndroidBridge.savePdfBase64 === 'function') {
        window.onAndroidSaveResult = (ok, message) => {
          els.downloadStatus.textContent = message;
          els.downloadStatus.className = ok ? 'download-status' : 'download-status error';
          els.btnDownloadPdf.disabled = false;
          els.btnDownloadPdf.textContent = 'Download Edited PDF';
        };
        const base64 = uint8ToBase64(outBytes);
        window.AndroidBridge.savePdfBase64(base64, outName);
        return;
      }

      const blob = new Blob([outBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      els.downloadStatus.textContent = `Downloaded "${outName}" successfully!`;
      els.downloadStatus.className = 'download-status';
    } catch (err) {
      els.downloadStatus.textContent = `Export failed: ${err?.message || err}`;
      els.downloadStatus.className = 'download-status error';
    } finally {
      if (!(window.AndroidBridge && typeof window.AndroidBridge.savePdfBase64 === 'function')) {
        els.btnDownloadPdf.disabled = false;
        els.btnDownloadPdf.textContent = 'Download Edited PDF';
      }
    }
  });

  function uint8ToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }
})();
