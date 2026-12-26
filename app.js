(function () {
  "use strict";

  const STORAGE_KEY = "orcamento_simples_rascunhos_v1";
  const DEFAULT_TITLE = "Orçamento Simples";

  function todayIso() {
    const now = new Date();
    const y = String(now.getFullYear());
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + d;
  }

  function formatDateBR(iso) {
    if (!iso || typeof iso !== "string") return "";
    const parts = iso.split("-");
    if (parts.length !== 3) return "";
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
      return "";
    }
    return (
      String(d).padStart(2, "0") +
      "/" +
      String(m).padStart(2, "0") +
      "/" +
      String(y)
    );
  }

  function addDaysToIso(iso, days) {
    if (!iso || !Number.isFinite(days)) return "";
    const parts = iso.split("-");
    if (parts.length !== 3) return "";
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
      return "";
    }
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + Math.max(0, Math.floor(days)));
    return (
      String(dt.getFullYear()) +
      "-" +
      String(dt.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(dt.getDate()).padStart(2, "0")
    );
  }

  function formatTimestampBR(isoString) {
    if (!isoString) return "";
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return "";
    const d = String(dt.getDate()).padStart(2, "0");
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const y = String(dt.getFullYear());
    const hh = String(dt.getHours()).padStart(2, "0");
    const mm = String(dt.getMinutes()).padStart(2, "0");
    return d + "/" + m + "/" + y + " " + hh + ":" + mm;
  }

  /**
   * Exact decimal parser using BigInt so money calculations never suffer from
   * IEEE-754 floating-point rounding errors.
   * Returns { int: BigInt, scale: BigInt } representing int / scale (>= 0).
   */
  function parseScaledDecimal(raw, treatSingleDotThousands) {
    if (raw == null) return { int: 0n, scale: 1n };
    let cleaned = String(raw).trim().replace(/R\$/gi, "").replace(/%/g, "").replace(/\s+/g, "");
    if (!cleaned) return { int: 0n, scale: 1n };

    cleaned = cleaned.replace(/[^\d.,-]/g, "");
    if (!cleaned || cleaned.startsWith("-")) {
      return { int: 0n, scale: 1n };
    }

    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    let normalized = cleaned;

    if (lastComma !== -1 && lastDot !== -1) {
      if (lastComma > lastDot) {
        normalized = cleaned.replace(/\./g, "").replace(/,/g, ".");
      } else {
        normalized = cleaned.replace(/,/g, "");
      }
    } else if (lastComma !== -1) {
      const commaParts = cleaned.split(",");
      if (commaParts.length > 2) {
        const dec = commaParts.pop();
        normalized = commaParts.join("") + "." + dec;
      } else {
        normalized = cleaned.replace(",", ".");
      }
    } else if (lastDot !== -1) {
      const dotParts = cleaned.split(".");
      if (dotParts.length > 2) {
        if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
          normalized = cleaned.replace(/\./g, "");
        } else {
          const dec = dotParts.pop();
          normalized = dotParts.join("") + "." + dec;
        }
      } else if (treatSingleDotThousands && /^\d{1,3}\.\d{3}$/.test(cleaned)) {
        normalized = cleaned.replace(".", "");
      }
    }

    if (!/^\d+(\.\d+)?$/.test(normalized)) {
      const fallback = normalized.replace(/[^\d.]/g, "");
      const idx = fallback.indexOf(".");
      if (idx !== -1) {
        normalized = fallback.slice(0, idx + 1) + fallback.slice(idx + 1).replace(/\./g, "");
      } else {
        normalized = fallback;
      }
    }

    if (!normalized) return { int: 0n, scale: 1n };

    const segs = normalized.split(".");
    const intPart = segs[0] || "0";
    const fracPart = segs[1] || "";

    if (!/^\d+$/.test(intPart) || (fracPart && !/^\d+$/.test(fracPart))) {
      return { int: 0n, scale: 1n };
    }

    const combined = intPart + fracPart;
    const scale = 10n ** BigInt(fracPart.length);
    return { int: BigInt(combined || "0"), scale: scale };
  }

  function divRoundHalfUp(numerator, denominator) {
    if (numerator <= 0n) return 0n;
    return (numerator + denominator / 2n) / denominator;
  }

  function parseCurrencyToCents(raw) {
    const parsed = parseScaledDecimal(raw, true);
    return divRoundHalfUp(parsed.int * 100n, parsed.scale);
  }

  function calculateLineTotalCents(qtyRaw, unitPriceRaw) {
    const qty = parseScaledDecimal(qtyRaw, false);
    const unitCents = parseCurrencyToCents(unitPriceRaw);
    if (qty.int <= 0n || unitCents <= 0n) return 0n;
    return divRoundHalfUp(qty.int * unitCents, qty.scale);
  }

  function calculateDiscountCents(subtotalCents, type, rawValue) {
    if (subtotalCents <= 0n) return 0n;
    if (type === "fixed") {
      const fixed = parseCurrencyToCents(rawValue);
      return fixed > subtotalCents ? subtotalCents : fixed;
    }
    const pct = parseScaledDecimal(rawValue, false);
    if (pct.int <= 0n) return 0n;
    const maxPctInt = 100n * pct.scale;
    const clampedPct = pct.int > maxPctInt ? maxPctInt : pct.int;
    return divRoundHalfUp(subtotalCents * clampedPct, 100n * pct.scale);
  }

  function formatCentsBRL(cents) {
    const negative = cents < 0n;
    const abs = negative ? -cents : cents;
    const intPart = (abs / 100n).toString();
    const fracPart = (abs % 100n).toString().padStart(2, "0");
    const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (negative ? "− " : "") + "R$ " + withThousands + "," + fracPart;
  }

  function formatQtyDisplay(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "0";
    const parsed = parseScaledDecimal(trimmed, false);
    if (parsed.int === 0n) return "0";
    const str = parsed.int.toString();
    const decimals = parsed.scale.toString().length - 1;
    if (decimals === 0) return str;
    const padded = str.padStart(decimals + 1, "0");
    const intPart = padded.slice(0, padded.length - decimals);
    const fracPart = padded.slice(padded.length - decimals).replace(/0+$/, "");
    return fracPart ? intPart + "," + fracPart : intPart;
  }

  function formatPercentDisplay(raw) {
    const parsed = parseScaledDecimal(raw, false);
    const maxInt = 100n * parsed.scale;
    const clamped = parsed.int > maxInt ? maxInt : parsed.int;
    const str = clamped.toString();
    const decimals = parsed.scale.toString().length - 1;
    if (decimals === 0) return str;
    const padded = str.padStart(decimals + 1, "0");
    const intPart = padded.slice(0, padded.length - decimals);
    const fracPart = padded.slice(padded.length - decimals).replace(/0+$/, "");
    return fracPart ? intPart + "," + fracPart : intPart;
  }

  function createSampleData() {
    return {
      issuerName: "Serviços Técnicos Exemplo",
      issuerDoc: "00.000.000/0001-00",
      issuerContact: "(11) 99999-0000 · contato@exemplo.com.br",
      quoteNumber: "2026-001",
      issueDate: todayIso(),
      validityDays: "15",
      clientName: "Cliente Exemplo",
      clientContact: "(11) 98888-0000 · compras@cliente-exemplo.com.br",
      discountType: "percent",
      discountValue: "5",
      notes:
        "Pagamento em duas parcelas: 50% na aprovação e 50% na conclusão dos serviços.\n" +
        "Prazo de execução: 5 dias úteis após confirmação.\n" +
        "Valores expressos em reais (R$).",
      items: [
        {
          description: "Levantamento técnico e diagnóstico inicial",
          qty: "1",
          unitPrice: "450,00"
        },
        {
          description: "Configuração e manutenção preventiva de equipamentos",
          qty: "3",
          unitPrice: "280,00"
        },
        {
          description: "Documentação técnica e orientação de uso",
          qty: "1,5",
          unitPrice: "160,00"
        }
      ]
    };
  }

  function createBlankData() {
    return {
      issuerName: "",
      issuerDoc: "",
      issuerContact: "",
      quoteNumber: "",
      issueDate: todayIso(),
      validityDays: "15",
      clientName: "",
      clientContact: "",
      discountType: "percent",
      discountValue: "0",
      notes: "",
      items: [{ description: "", qty: "1", unitPrice: "" }]
    };
  }

  function cloneData(data) {
    return {
      issuerName: String(data.issuerName || ""),
      issuerDoc: String(data.issuerDoc || ""),
      issuerContact: String(data.issuerContact || ""),
      quoteNumber: String(data.quoteNumber || ""),
      issueDate: String(data.issueDate || ""),
      validityDays: String(data.validityDays != null ? data.validityDays : ""),
      clientName: String(data.clientName || ""),
      clientContact: String(data.clientContact || ""),
      discountType: data.discountType === "fixed" ? "fixed" : "percent",
      discountValue: String(data.discountValue != null ? data.discountValue : ""),
      notes: String(data.notes || ""),
      items: Array.isArray(data.items) && data.items.length > 0
        ? data.items.map(function (it) {
            return {
              description: String(it.description || ""),
              qty: String(it.qty != null ? it.qty : ""),
              unitPrice: String(it.unitPrice != null ? it.unitPrice : "")
            };
          })
        : [{ description: "", qty: "1", unitPrice: "" }]
    };
  }

  function computeTotals(data) {
    let subtotalCents = 0n;
    const itemTotals = data.items.map(function (item) {
      const lineTotal = calculateLineTotalCents(item.qty, item.unitPrice);
      subtotalCents += lineTotal;
      return lineTotal;
    });
    const discountCents = calculateDiscountCents(
      subtotalCents,
      data.discountType,
      data.discountValue
    );
    const totalCents = subtotalCents > discountCents ? subtotalCents - discountCents : 0n;
    return {
      itemTotals: itemTotals,
      subtotalCents: subtotalCents,
      discountCents: discountCents,
      totalCents: totalCents
    };
  }

  /* State */
  let state = createSampleData();
  let activeDraftId = null;
  let pendingDeleteId = null;
  let deleteConfirmTimer = null;
  let statusTimer = null;

  /* DOM refs */
  const el = {
    statusBar: document.getElementById("status-bar"),
    btnNew: document.getElementById("btn-new"),
    btnSaveDraft: document.getElementById("btn-save-draft"),
    btnSaveDraftLabel: document.getElementById("btn-save-draft-label"),
    btnPrint: document.getElementById("btn-print"),
    btnAddItem: document.getElementById("btn-add-item"),
    issuerName: document.getElementById("issuer-name"),
    issuerDoc: document.getElementById("issuer-doc"),
    issuerContact: document.getElementById("issuer-contact"),
    quoteNumber: document.getElementById("quote-number"),
    issueDate: document.getElementById("issue-date"),
    validityDays: document.getElementById("validity-days"),
    clientName: document.getElementById("client-name"),
    clientContact: document.getElementById("client-contact"),
    discountType: document.getElementById("discount-type"),
    discountValue: document.getElementById("discount-value"),
    discountValueLabel: document.getElementById("discount-value-label"),
    notes: document.getElementById("notes"),
    itemsContainer: document.getElementById("items-container"),
    draftsCount: document.getElementById("drafts-count"),
    draftsList: document.getElementById("drafts-list"),
    activeDraftIndicator: document.getElementById("active-draft-indicator"),
    previewIssuerName: document.getElementById("preview-issuer-name"),
    previewIssuerDoc: document.getElementById("preview-issuer-doc"),
    previewIssuerContact: document.getElementById("preview-issuer-contact"),
    previewQuoteNumber: document.getElementById("preview-quote-number"),
    previewIssueDateRow: document.getElementById("preview-issue-date-row"),
    previewIssueDate: document.getElementById("preview-issue-date"),
    previewValidUntilRow: document.getElementById("preview-valid-until-row"),
    previewValidUntil: document.getElementById("preview-valid-until"),
    previewClientName: document.getElementById("preview-client-name"),
    previewClientContact: document.getElementById("preview-client-contact"),
    previewItemsBody: document.getElementById("preview-items-body"),
    previewSubtotal: document.getElementById("preview-subtotal"),
    previewDiscountRow: document.getElementById("preview-discount-row"),
    previewDiscountLabel: document.getElementById("preview-discount-label"),
    previewDiscount: document.getElementById("preview-discount"),
    previewTotal: document.getElementById("preview-total"),
    previewNotesSection: document.getElementById("preview-notes-section"),
    previewNotes: document.getElementById("preview-notes")
  };

  function showStatus(message, isError) {
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    el.statusBar.textContent = message;
    el.statusBar.classList.toggle("is-error", Boolean(isError));
    el.statusBar.hidden = false;
    statusTimer = setTimeout(function () {
      el.statusBar.hidden = true;
    }, 4000);
  }

  /* localStorage helpers */
  function readDrafts() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_err) {
      return [];
    }
  }

  function writeDrafts(drafts) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
      return true;
    } catch (_err) {
      showStatus("Não foi possível acessar o armazenamento local do navegador.", true);
      return false;
    }
  }

  function generateDraftTitle(data) {
    const num = data.quoteNumber.trim();
    const client = data.clientName.trim();
    if (num && client) return num + " · " + client;
    if (client) return client;
    if (num) return "Orçamento " + num;
    return "Orçamento sem título";
  }

  function makeId() {
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  /* Render form fields */
  function syncFormInputsFromState() {
    el.issuerName.value = state.issuerName;
    el.issuerDoc.value = state.issuerDoc;
    el.issuerContact.value = state.issuerContact;
    el.quoteNumber.value = state.quoteNumber;
    el.issueDate.value = state.issueDate;
    el.validityDays.value = state.validityDays;
    el.clientName.value = state.clientName;
    el.clientContact.value = state.clientContact;
    el.discountType.value = state.discountType;
    el.discountValue.value = state.discountValue;
    el.notes.value = state.notes;
    updateDiscountLabel();
  }

  function updateDiscountLabel() {
    el.discountValueLabel.textContent =
      state.discountType === "fixed" ? "Valor (R$)" : "Valor (%)";
  }

  function renderItemsEditor() {
    const fragment = document.createDocumentFragment();

    state.items.forEach(function (item, index) {
      const row = document.createElement("div");
      row.className = "item-row";
      row.dataset.index = String(index);

      const top = document.createElement("div");
      top.className = "item-row-top";

      const labelIdx = document.createElement("span");
      labelIdx.className = "item-index";
      labelIdx.textContent = "Item " + (index + 1);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "btn btn-danger-ghost";
      removeBtn.textContent = "Remover";
      removeBtn.addEventListener("click", function () {
        if (state.items.length === 1) {
          state.items[0] = { description: "", qty: "1", unitPrice: "" };
        } else {
          state.items.splice(index, 1);
        }
        renderItemsEditor();
        renderPreview();
      });

      top.appendChild(labelIdx);
      top.appendChild(removeBtn);

      const descField = document.createElement("div");
      descField.className = "field";

      const descLabel = document.createElement("label");
      const descId = "item-desc-" + index;
      descLabel.setAttribute("for", descId);
      descLabel.textContent = "Descrição";

      const descInput = document.createElement("input");
      descInput.type = "text";
      descInput.id = descId;
      descInput.placeholder = "Descrição do serviço ou produto";
      descInput.value = item.description;
      descInput.addEventListener("input", function () {
        state.items[index].description = descInput.value;
        renderPreview();
      });

      descField.appendChild(descLabel);
      descField.appendChild(descInput);

      const metrics = document.createElement("div");
      metrics.className = "item-row-metrics";

      const qtyField = document.createElement("div");
      qtyField.className = "field";
      const qtyLabel = document.createElement("label");
      const qtyId = "item-qty-" + index;
      qtyLabel.setAttribute("for", qtyId);
      qtyLabel.textContent = "Quantidade";
      const qtyInput = document.createElement("input");
      qtyInput.type = "text";
      qtyInput.id = qtyId;
      qtyInput.setAttribute("inputmode", "decimal");
      qtyInput.placeholder = "1";
      qtyInput.value = item.qty;

      const unitField = document.createElement("div");
      unitField.className = "field";
      const unitLabel = document.createElement("label");
      const unitId = "item-unit-" + index;
      unitLabel.setAttribute("for", unitId);
      unitLabel.textContent = "Unitário (R$)";
      const unitInput = document.createElement("input");
      unitInput.type = "text";
      unitInput.id = unitId;
      unitInput.setAttribute("inputmode", "decimal");
      unitInput.placeholder = "0,00";
      unitInput.value = item.unitPrice;

      const subField = document.createElement("div");
      subField.className = "field item-subtotal-field";
      const subLabel = document.createElement("label");
      subLabel.textContent = "Subtotal";
      const subDisplay = document.createElement("div");
      subDisplay.className = "item-subtotal-display";
      subDisplay.textContent = formatCentsBRL(
        calculateLineTotalCents(item.qty, item.unitPrice)
      );

      function updateLineSubtotal() {
        subDisplay.textContent = formatCentsBRL(
          calculateLineTotalCents(
            state.items[index].qty,
            state.items[index].unitPrice
          )
        );
      }

      qtyInput.addEventListener("input", function () {
        state.items[index].qty = qtyInput.value;
        updateLineSubtotal();
        renderPreview();
      });

      unitInput.addEventListener("input", function () {
        state.items[index].unitPrice = unitInput.value;
        updateLineSubtotal();
        renderPreview();
      });

      qtyField.appendChild(qtyLabel);
      qtyField.appendChild(qtyInput);

      unitField.appendChild(unitLabel);
      unitField.appendChild(unitInput);

      subField.appendChild(subLabel);
      subField.appendChild(subDisplay);

      metrics.appendChild(qtyField);
      metrics.appendChild(unitField);
      metrics.appendChild(subField);

      row.appendChild(top);
      row.appendChild(descField);
      row.appendChild(metrics);
      fragment.appendChild(row);
    });

    el.itemsContainer.replaceChildren(fragment);
  }

  /* Render A4 quote preview */
  function setOptionalText(node, value) {
    const trimmed = String(value || "").trim();
    node.textContent = trimmed;
    node.hidden = trimmed.length === 0;
  }

  function renderPreview() {
    const issuerName = state.issuerName.trim() || "Nome do emissor";
    el.previewIssuerName.textContent = issuerName;
    setOptionalText(el.previewIssuerDoc, state.issuerDoc ? "CPF/CNPJ: " + state.issuerDoc.trim() : "");
    setOptionalText(el.previewIssuerContact, state.issuerContact);

    const quoteNum = state.quoteNumber.trim();
    el.previewQuoteNumber.textContent = quoteNum ? "Nº " + quoteNum : "Sem número";

    const issueFormatted = formatDateBR(state.issueDate);
    if (issueFormatted) {
      el.previewIssueDate.textContent = issueFormatted;
      el.previewIssueDateRow.hidden = false;
    } else {
      el.previewIssueDateRow.hidden = true;
    }

    const rawDays = state.validityDays.trim();
    const parsedDays = rawDays === "" ? NaN : Number(rawDays);
    if (issueFormatted && Number.isFinite(parsedDays) && parsedDays >= 0) {
      const validIso = addDaysToIso(state.issueDate, parsedDays);
      const validFormatted = formatDateBR(validIso);
      const daysLabel = Math.floor(parsedDays) === 1 ? "1 dia" : Math.floor(parsedDays) + " dias";
      el.previewValidUntil.textContent = validFormatted
        ? validFormatted + " (" + daysLabel + ")"
        : daysLabel;
      el.previewValidUntilRow.hidden = false;
    } else if (Number.isFinite(parsedDays) && parsedDays >= 0) {
      const daysLabel = Math.floor(parsedDays) === 1 ? "1 dia" : Math.floor(parsedDays) + " dias";
      el.previewValidUntil.textContent = daysLabel;
      el.previewValidUntilRow.hidden = false;
    } else {
      el.previewValidUntilRow.hidden = true;
    }

    el.previewClientName.textContent = state.clientName.trim() || "Nome do cliente";
    setOptionalText(el.previewClientContact, state.clientContact);

    const totals = computeTotals(state);
    const tbodyFrag = document.createDocumentFragment();

    const populatedItems = [];
    state.items.forEach(function (item, idx) {
      const hasAnyContent =
        item.description.trim() !== "" ||
        item.unitPrice.trim() !== "";
      if (hasAnyContent) {
        populatedItems.push({
          description: item.description.trim() || "Item sem descrição",
          qty: item.qty,
          unitCents: parseCurrencyToCents(item.unitPrice),
          lineCents: totals.itemTotals[idx]
        });
      }
    });

    if (populatedItems.length === 0) {
      const tr = document.createElement("tr");
      tr.className = "empty-row";
      const td = document.createElement("td");
      td.colSpan = 4;
      td.textContent = "Nenhum item adicionado.";
      tr.appendChild(td);
      tbodyFrag.appendChild(tr);
    } else {
      populatedItems.forEach(function (rowItem) {
        const tr = document.createElement("tr");

        const tdDesc = document.createElement("td");
        tdDesc.textContent = rowItem.description;

        const tdQty = document.createElement("td");
        tdQty.className = "num";
        tdQty.textContent = formatQtyDisplay(rowItem.qty);

        const tdUnit = document.createElement("td");
        tdUnit.className = "num";
        tdUnit.textContent = formatCentsBRL(rowItem.unitCents);

        const tdTotal = document.createElement("td");
        tdTotal.className = "num col-total";
        tdTotal.textContent = formatCentsBRL(rowItem.lineCents);

        tr.appendChild(tdDesc);
        tr.appendChild(tdQty);
        tr.appendChild(tdUnit);
        tr.appendChild(tdTotal);
        tbodyFrag.appendChild(tr);
      });
    }

    el.previewItemsBody.replaceChildren(tbodyFrag);

    el.previewSubtotal.textContent = formatCentsBRL(totals.subtotalCents);

    if (totals.discountCents > 0n) {
      el.previewDiscountRow.hidden = false;
      el.previewDiscountLabel.textContent =
        state.discountType === "percent"
          ? "Desconto (" + formatPercentDisplay(state.discountValue) + "%)"
          : "Desconto";
      el.previewDiscount.textContent = "− " + formatCentsBRL(totals.discountCents);
    } else {
      el.previewDiscountRow.hidden = true;
    }

    el.previewTotal.textContent = formatCentsBRL(totals.totalCents);

    const notesText = state.notes.trim();
    if (notesText) {
      el.previewNotes.textContent = notesText;
      el.previewNotesSection.hidden = false;
    } else {
      el.previewNotes.textContent = "";
      el.previewNotesSection.hidden = true;
    }

    updateDocumentTitle();
  }

  function updateDocumentTitle() {
    const num = state.quoteNumber.trim();
    const client = state.clientName.trim();
    if (num && client) {
      document.title = "Orçamento " + num + " - " + client;
    } else if (client) {
      document.title = "Orçamento - " + client;
    } else if (num) {
      document.title = "Orçamento " + num;
    } else {
      document.title = DEFAULT_TITLE;
    }
  }

  /* Render saved drafts */
  function renderDrafts() {
    const drafts = readDrafts();
    el.draftsCount.textContent = String(drafts.length);

    const activeDraft = activeDraftId
      ? drafts.find(function (d) { return d.id === activeDraftId; })
      : null;

    if (activeDraft) {
      el.activeDraftIndicator.textContent =
        "Editando rascunho: " + activeDraft.title + " (salvar atualiza este registro).";
      el.activeDraftIndicator.hidden = false;
      if (el.btnSaveDraftLabel) {
        el.btnSaveDraftLabel.textContent = "Atualizar rascunho";
      } else {
        el.btnSaveDraft.textContent = "Atualizar rascunho";
      }
    } else {
      activeDraftId = null;
      el.activeDraftIndicator.textContent = "";
      el.activeDraftIndicator.hidden = true;
      if (el.btnSaveDraftLabel) {
        el.btnSaveDraftLabel.textContent = "Salvar rascunho";
      } else {
        el.btnSaveDraft.textContent = "Salvar rascunho";
      }
    }

    const fragment = document.createDocumentFragment();

    if (drafts.length === 0) {
      const empty = document.createElement("p");
      empty.className = "drafts-empty";
      empty.textContent =
        "Nenhum rascunho salvo neste navegador. Os dados ficam armazenados apenas localmente.";
      fragment.appendChild(empty);
      el.draftsList.replaceChildren(fragment);
      return;
    }

    drafts.forEach(function (draft) {
      const card = document.createElement("div");
      card.className = "draft-item" + (draft.id === activeDraftId ? " is-active" : "");

      const info = document.createElement("div");
      info.className = "draft-info";

      const title = document.createElement("p");
      title.className = "draft-title";
      title.textContent = draft.title || "Orçamento sem título";

      const totalCents = draft.data ? computeTotals(cloneData(draft.data)).totalCents : 0n;
      const meta = document.createElement("p");
      meta.className = "draft-meta";
      const updatedText = formatTimestampBR(draft.updatedAt);
      meta.textContent =
        formatCentsBRL(totalCents) + (updatedText ? " · " + updatedText : "");

      info.appendChild(title);
      info.appendChild(meta);

      const actions = document.createElement("div");
      actions.className = "draft-actions";

      const loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "btn btn-secondary btn-sm";
      loadBtn.textContent = "Carregar";
      loadBtn.addEventListener("click", function () {
        loadDraft(draft.id);
      });

      const isConfirming = pendingDeleteId === draft.id;
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = isConfirming
        ? "btn btn-danger-confirm"
        : "btn btn-danger-ghost";
      delBtn.textContent = isConfirming ? "Confirmar" : "Excluir";
      delBtn.addEventListener("click", function () {
        if (pendingDeleteId === draft.id) {
          deleteDraft(draft.id);
        } else {
          pendingDeleteId = draft.id;
          if (deleteConfirmTimer) clearTimeout(deleteConfirmTimer);
          deleteConfirmTimer = setTimeout(function () {
            pendingDeleteId = null;
            renderDrafts();
          }, 4000);
          renderDrafts();
        }
      });

      actions.appendChild(loadBtn);
      actions.appendChild(delBtn);

      card.appendChild(info);
      card.appendChild(actions);
      fragment.appendChild(card);
    });

    el.draftsList.replaceChildren(fragment);
  }

  function saveDraft() {
    const drafts = readDrafts();
    const title = generateDraftTitle(state);
    const nowIso = new Date().toISOString();
    const snapshot = cloneData(state);

    if (activeDraftId) {
      const idx = drafts.findIndex(function (d) { return d.id === activeDraftId; });
      if (idx !== -1) {
        drafts[idx] = {
          id: activeDraftId,
          title: title,
          updatedAt: nowIso,
          data: snapshot
        };
        if (writeDrafts(drafts)) {
          renderDrafts();
          showStatus("Rascunho atualizado: " + title + ".");
        }
        return;
      }
    }

    const newId = makeId();
    drafts.unshift({
      id: newId,
      title: title,
      updatedAt: nowIso,
      data: snapshot
    });
    if (writeDrafts(drafts)) {
      activeDraftId = newId;
      renderDrafts();
      showStatus("Rascunho salvo: " + title + ".");
    }
  }

  function loadDraft(id) {
    const drafts = readDrafts();
    const found = drafts.find(function (d) { return d.id === id; });
    if (!found || !found.data) {
      showStatus("Rascunho não encontrado.", true);
      return;
    }
    state = cloneData(found.data);
    activeDraftId = found.id;
    pendingDeleteId = null;
    syncFormInputsFromState();
    renderItemsEditor();
    renderPreview();
    renderDrafts();
    showStatus("Rascunho carregado: " + found.title + ".");
  }

  function deleteDraft(id) {
    if (deleteConfirmTimer) {
      clearTimeout(deleteConfirmTimer);
      deleteConfirmTimer = null;
    }
    const drafts = readDrafts();
    const target = drafts.find(function (d) { return d.id === id; });
    const filtered = drafts.filter(function (d) { return d.id !== id; });
    if (writeDrafts(filtered)) {
      if (activeDraftId === id) {
        activeDraftId = null;
      }
      pendingDeleteId = null;
      renderDrafts();
      showStatus("Rascunho excluído" + (target ? ": " + target.title + "." : "."));
    }
  }

  /* Bind static inputs */
  function bindField(inputEl, key) {
    inputEl.addEventListener("input", function () {
      state[key] = inputEl.value;
      renderPreview();
    });
  }

  bindField(el.issuerName, "issuerName");
  bindField(el.issuerDoc, "issuerDoc");
  bindField(el.issuerContact, "issuerContact");
  bindField(el.quoteNumber, "quoteNumber");
  bindField(el.issueDate, "issueDate");
  bindField(el.validityDays, "validityDays");
  bindField(el.clientName, "clientName");
  bindField(el.clientContact, "clientContact");
  bindField(el.discountValue, "discountValue");
  bindField(el.notes, "notes");

  el.discountType.addEventListener("change", function () {
    state.discountType = el.discountType.value === "fixed" ? "fixed" : "percent";
    updateDiscountLabel();
    renderPreview();
  });

  el.btnAddItem.addEventListener("click", function () {
    state.items.push({ description: "", qty: "1", unitPrice: "" });
    renderItemsEditor();
    renderPreview();
    const newIndex = state.items.length - 1;
    const newInput = document.getElementById("item-desc-" + newIndex);
    if (newInput) newInput.focus();
  });

  el.btnNew.addEventListener("click", function () {
    state = createBlankData();
    activeDraftId = null;
    pendingDeleteId = null;
    syncFormInputsFromState();
    renderItemsEditor();
    renderPreview();
    renderDrafts();
    el.issuerName.focus();
    showStatus("Novo orçamento iniciado.");
  });

  el.btnSaveDraft.addEventListener("click", saveDraft);

  el.btnPrint.addEventListener("click", function () {
    window.print();
  });

  /* Initial render */
  syncFormInputsFromState();
  renderItemsEditor();
  renderPreview();
  renderDrafts();
})();
