(function () {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (window.__kaioWidgetLoaded) return;
  window.__kaioWidgetLoaded = true;

  var scriptEl =
    document.currentScript ||
    document.querySelector('script[data-key][src*="widget.js"]');
  if (!scriptEl) return;

  var widgetKey = (scriptEl.getAttribute("data-key") || "").trim();
  if (!widgetKey) return;

  var apiBase = "";
  try {
    apiBase = new URL(scriptEl.src, window.location.href).origin;
  } catch (e) {
    apiBase = window.location.origin;
  }

  var SESSION_STORAGE_KEY = "kaio_widget_session_" + widgetKey;
  var MESSAGES_STORAGE_KEY = "kaio_widget_messages_" + widgetKey;

  function generateSessionId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return "w_sess_" + window.crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    }
    return (
      "w_sess_" +
      Date.now().toString(36) +
      Math.random().toString(36).slice(2, 10)
    );
  }

  function loadSessionId() {
    try {
      var existing = window.localStorage.getItem(SESSION_STORAGE_KEY);
      if (existing && existing.trim()) return existing.trim();
      var fresh = generateSessionId();
      window.localStorage.setItem(SESSION_STORAGE_KEY, fresh);
      return fresh;
    } catch (e) {
      return generateSessionId();
    }
  }

  function loadMessages(welcomeMessage) {
    try {
      var raw = window.localStorage.getItem(MESSAGES_STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      // Ignore storage access errors in private contexts
    }
    if (welcomeMessage && welcomeMessage.trim()) {
      return [{ role: "assistant", content: welcomeMessage.trim() }];
    }
    return [];
  }

  function saveMessages(list) {
    try {
      window.localStorage.setItem(
        MESSAGES_STORAGE_KEY,
        JSON.stringify(list.slice(-60))
      );
    } catch (e) {
      // Ignore storage quota errors
    }
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderFormattedMessage(text) {
    var safe = escapeHtml(text || "");
    safe = safe.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );
    safe = safe.replace(
      /(^|[\s(])(https?:\/\/[^\s<)]+)/g,
      '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>'
    );
    safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    safe = safe.replace(/\n/g, "<br>");
    return safe;
  }

  function hexToRgba(hex, alpha) {
    var clean = String(hex || "#216CFD").replace("#", "");
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
      return "rgba(33, 108, 253, " + alpha + ")";
    }
    var r = parseInt(clean.slice(0, 2), 16);
    var g = parseInt(clean.slice(2, 4), 16);
    var b = parseInt(clean.slice(4, 6), 16);
    return "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
  }

  function mountWidget(config) {
    if (!config || !config.enabled) return;

    var accent = config.accent_color || "#216CFD";
    var title = config.title || "Klaudsense Assistant";
    var subtitle = config.subtitle || "AI, Cloud & Cybersecurity Advisory";
    var welcome =
      config.welcome_message ||
      "Hi there! Ask anything about our solutions or request a discovery session.";

    var sessionId = loadSessionId();
    var messages = loadMessages(welcome);
    var isOpen = false;
    var isSending = false;
    var showLeadForm = false;
    var isSubmittingLead = false;

    var existingRoot = document.getElementById("kaio-widget-root");
    if (existingRoot && existingRoot.parentNode) {
      existingRoot.parentNode.removeChild(existingRoot);
    }

    var host = document.createElement("div");
    host.id = "kaio-widget-root";
    document.body.appendChild(host);

    var shadow = host.attachShadow({ mode: "open" });

    var style = document.createElement("style");
    style.textContent = [
      ":host { all: initial; font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }",
      "* { box-sizing: border-box; }",
      ".kaio-shell { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; display: flex; flex-direction: column; align-items: flex-end; gap: 12px; color: #F3F6FC; }",
      ".kaio-launcher { width: 56px; height: 56px; border-radius: 9999px; border: 1px solid rgba(255,255,255,0.16); background: linear-gradient(135deg, " +
        accent +
        " 0%, #6F34FD 100%); color: #FFFFFF; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 12px 30px " +
        hexToRgba(accent, 0.35) +
        ", 0 4px 12px rgba(0,0,0,0.45); transition: transform 0.15s ease, box-shadow 0.15s ease; }",
      ".kaio-launcher:hover { transform: translateY(-2px); box-shadow: 0 16px 34px " +
        hexToRgba(accent, 0.45) +
        ", 0 6px 14px rgba(0,0,0,0.5); }",
      ".kaio-window { width: 380px; max-width: calc(100vw - 24px); height: 560px; max-height: calc(100vh - 104px); background: #0B0E17; border: 1px solid #23293D; border-radius: 14px; display: none; flex-direction: column; overflow: hidden; box-shadow: 0 24px 64px rgba(0,0,0,0.65); }",
      ".kaio-window.open { display: flex; }",
      ".kaio-header { background: #131826; border-bottom: 1px solid #23293D; padding: 14px 14px 12px; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }",
      ".kaio-title-wrap { min-width: 0; flex: 1; }",
      ".kaio-title-row { display: flex; align-items: center; gap: 8px; }",
      ".kaio-status-dot { width: 8px; height: 8px; border-radius: 9999px; background: #22C55E; box-shadow: 0 0 0 3px rgba(34,197,94,0.16); flex-shrink: 0; }",
      ".kaio-title { font-size: 14px; font-weight: 600; color: #F8FAFC; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
      ".kaio-subtitle { margin: 3px 0 0 16px; font-size: 12px; color: #94A3B8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
      ".kaio-header-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }",
      ".kaio-discovery-btn { height: 28px; padding: 0 10px; border-radius: 6px; border: 1px solid " +
        hexToRgba(accent, 0.45) +
        "; background: " +
        hexToRgba(accent, 0.14) +
        "; color: #E2E8F0; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background 0.12s ease, border-color 0.12s ease; }",
      ".kaio-discovery-btn:hover { background: " +
        hexToRgba(accent, 0.25) +
        "; border-color: " +
        accent +
        "; }",
      ".kaio-close-btn { width: 28px; height: 28px; border-radius: 6px; border: 1px solid #23293D; background: #0B0E17; color: #94A3B8; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }",
      ".kaio-close-btn:hover { color: #F8FAFC; border-color: #36415E; }",
      ".kaio-body { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; background: #0B0E17; }",
      ".kaio-msg-row { display: flex; width: 100%; }",
      ".kaio-msg-row.user { justify-content: flex-end; }",
      ".kaio-msg-row.assistant { justify-content: flex-start; }",
      ".kaio-bubble { max-width: 85%; padding: 10px 12px; border-radius: 10px; font-size: 13px; line-height: 1.5; word-break: break-word; }",
      ".kaio-msg-row.user .kaio-bubble { background: " +
        accent +
        "; color: #FFFFFF; border-bottom-right-radius: 4px; }",
      ".kaio-msg-row.assistant .kaio-bubble { background: #131826; border: 1px solid #23293D; color: #E2E8F0; border-bottom-left-radius: 4px; }",
      ".kaio-bubble a { color: #60A5FA; text-decoration: underline; }",
      ".kaio-typing { display: inline-flex; align-items: center; gap: 4px; padding: 4px 2px; }",
      ".kaio-typing span { width: 6px; height: 6px; border-radius: 9999px; background: #94A3B8; animation: kaio-bounce 1.2s infinite ease-in-out; }",
      ".kaio-typing span:nth-child(2) { animation-delay: 0.15s; }",
      ".kaio-typing span:nth-child(3) { animation-delay: 0.3s; }",
      "@keyframes kaio-bounce { 0%, 80%, 100% { opacity: 0.35; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }",
      ".kaio-lead-card { display: none; border-top: 1px solid #23293D; background: #131826; padding: 12px 14px; gap: 8px; flex-direction: column; }",
      ".kaio-lead-card.open { display: flex; }",
      ".kaio-lead-head { display: flex; align-items: center; justify-content: space-between; }",
      ".kaio-lead-title { font-size: 12px; font-weight: 600; color: #F8FAFC; margin: 0; }",
      ".kaio-lead-cancel { border: none; background: transparent; color: #94A3B8; font-size: 11px; cursor: pointer; padding: 2px 4px; }",
      ".kaio-lead-cancel:hover { color: #F8FAFC; }",
      ".kaio-input { width: 100%; background: #0B0E17; border: 1px solid #23293D; border-radius: 7px; padding: 8px 10px; font-size: 12px; color: #F8FAFC; font-family: inherit; outline: none; }",
      ".kaio-input:focus { border-color: " + accent + "; }",
      ".kaio-textarea { min-height: 54px; resize: vertical; }",
      ".kaio-lead-error { font-size: 11px; color: #FCA5A5; margin: 0; }",
      ".kaio-lead-submit { height: 32px; border: none; border-radius: 7px; background: linear-gradient(135deg, " +
        accent +
        " 0%, #6F34FD 100%); color: #FFFFFF; font-size: 12px; font-weight: 600; cursor: pointer; }",
      ".kaio-lead-submit:disabled { opacity: 0.55; cursor: not-allowed; }",
      ".kaio-footer { border-top: 1px solid #23293D; background: #131826; padding: 10px 12px 8px; display: flex; flex-direction: column; gap: 6px; }",
      ".kaio-compose { display: flex; align-items: center; gap: 8px; }",
      ".kaio-compose-input { flex: 1; height: 36px; background: #0B0E17; border: 1px solid #23293D; border-radius: 8px; padding: 0 11px; font-size: 13px; color: #F8FAFC; font-family: inherit; outline: none; }",
      ".kaio-compose-input:focus { border-color: " + accent + "; }",
      ".kaio-send-btn { width: 36px; height: 36px; border-radius: 8px; border: none; background: " +
        accent +
        "; color: #FFFFFF; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }",
      ".kaio-send-btn:disabled { opacity: 0.5; cursor: not-allowed; }",
      ".kaio-footer-meta { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #64748B; }",
      ".kaio-footer-link { border: none; background: transparent; color: #94A3B8; font-size: 11px; cursor: pointer; padding: 0; text-decoration: underline; }",
      ".kaio-footer-link:hover { color: #F8FAFC; }",
      "@media (max-width: 520px) {",
      "  .kaio-shell { right: 0; bottom: 0; left: 0; padding: 12px; align-items: flex-end; }",
      "  .kaio-window { width: 100%; max-width: 100%; height: calc(100dvh - 88px); max-height: calc(100dvh - 88px); }",
      "}",
    ].join("\n");
    shadow.appendChild(style);

    var shell = document.createElement("div");
    shell.className = "kaio-shell";

    var win = document.createElement("section");
    win.className = "kaio-window";
    win.setAttribute("aria-label", title);

    var header = document.createElement("header");
    header.className = "kaio-header";
    header.innerHTML = [
      '<div class="kaio-title-wrap">',
      '  <div class="kaio-title-row">',
      '    <span class="kaio-status-dot" aria-hidden="true"></span>',
      '    <h2 class="kaio-title"></h2>',
      "  </div>",
      '  <p class="kaio-subtitle"></p>',
      "</div>",
      '<div class="kaio-header-actions">',
      '  <button type="button" class="kaio-discovery-btn">Request Discovery</button>',
      '  <button type="button" class="kaio-close-btn" aria-label="Close chat">',
      '    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
      "  </button>",
      "</div>",
    ].join("");
    header.querySelector(".kaio-title").textContent = title;
    header.querySelector(".kaio-subtitle").textContent = subtitle;

    var body = document.createElement("div");
    body.className = "kaio-body";

    var leadCard = document.createElement("form");
    leadCard.className = "kaio-lead-card";
    leadCard.innerHTML = [
      '<div class="kaio-lead-head">',
      '  <p class="kaio-lead-title">Request a Discovery Session</p>',
      '  <button type="button" class="kaio-lead-cancel">Hide</button>',
      "</div>",
      '<input class="kaio-input" name="name" type="text" placeholder="Your name *" required maxlength="120" />',
      '<input class="kaio-input" name="contact_info" type="text" placeholder="Email or WhatsApp *" required maxlength="160" />',
      '<input class="kaio-input" name="company" type="text" placeholder="Company (optional)" maxlength="160" />',
      '<textarea class="kaio-input kaio-textarea" name="notes" placeholder="What would you like to discuss?"></textarea>',
      '<p class="kaio-lead-error" hidden></p>',
      '<button type="submit" class="kaio-lead-submit">Submit Request</button>',
    ].join("");

    var footer = document.createElement("footer");
    footer.className = "kaio-footer";
    footer.innerHTML = [
      '<form class="kaio-compose">',
      '  <input type="text" class="kaio-compose-input" placeholder="Ask a question..." aria-label="Message" />',
      '  <button type="submit" class="kaio-send-btn" aria-label="Send message">',
      '    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22 11 13 2 9 22 2Z"/></svg>',
      "  </button>",
      "</form>",
      '<div class="kaio-footer-meta">',
      "  <span>Powered by Kaio</span>",
      '  <button type="button" class="kaio-footer-link">Request Discovery</button>',
      "</div>",
    ].join("");

    win.appendChild(header);
    win.appendChild(body);
    win.appendChild(leadCard);
    win.appendChild(footer);

    var launcher = document.createElement("button");
    launcher.type = "button";
    launcher.className = "kaio-launcher";
    launcher.setAttribute("aria-label", "Open " + title);

    var chatSvg =
      '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    var closeSvg =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    launcher.innerHTML = chatSvg;

    shell.appendChild(win);
    shell.appendChild(launcher);
    shadow.appendChild(shell);

    var composeForm = footer.querySelector(".kaio-compose");
    var composeInput = footer.querySelector(".kaio-compose-input");
    var sendBtn = footer.querySelector(".kaio-send-btn");
    var discoveryBtn = header.querySelector(".kaio-discovery-btn");
    var footerDiscoveryBtn = footer.querySelector(".kaio-footer-link");
    var closeWinBtn = header.querySelector(".kaio-close-btn");
    var leadCancelBtn = leadCard.querySelector(".kaio-lead-cancel");
    var leadErrorEl = leadCard.querySelector(".kaio-lead-error");
    var leadSubmitBtn = leadCard.querySelector(".kaio-lead-submit");

    function renderMessages() {
      body.innerHTML = "";
      for (var i = 0; i < messages.length; i++) {
        var msg = messages[i];
        var row = document.createElement("div");
        row.className =
          "kaio-msg-row " + (msg.role === "user" ? "user" : "assistant");
        var bubble = document.createElement("div");
        bubble.className = "kaio-bubble";
        bubble.innerHTML = renderFormattedMessage(msg.content);
        row.appendChild(bubble);
        body.appendChild(row);
      }
      if (isSending) {
        var typingRow = document.createElement("div");
        typingRow.className = "kaio-msg-row assistant";
        var typingBubble = document.createElement("div");
        typingBubble.className = "kaio-bubble";
        typingBubble.innerHTML =
          '<div class="kaio-typing" aria-label="Typing"><span></span><span></span><span></span></div>';
        typingRow.appendChild(typingBubble);
        body.appendChild(typingRow);
      }
      body.scrollTop = body.scrollHeight;
    }

    function setOpen(nextOpen) {
      isOpen = nextOpen;
      win.classList.toggle("open", isOpen);
      launcher.innerHTML = isOpen ? closeSvg : chatSvg;
      launcher.setAttribute(
        "aria-label",
        (isOpen ? "Close " : "Open ") + title
      );
      if (isOpen) {
        renderMessages();
        composeInput.focus();
      }
    }

    function toggleLeadForm(forceOpen) {
      showLeadForm =
        typeof forceOpen === "boolean" ? forceOpen : !showLeadForm;
      leadCard.classList.toggle("open", showLeadForm);
      leadErrorEl.hidden = true;
      leadErrorEl.textContent = "";
      if (showLeadForm) {
        var nameField = leadCard.querySelector('input[name="name"]');
        if (nameField) nameField.focus();
      }
    }

    launcher.addEventListener("click", function () {
      setOpen(!isOpen);
    });
    closeWinBtn.addEventListener("click", function () {
      setOpen(false);
    });
    discoveryBtn.addEventListener("click", function () {
      toggleLeadForm();
    });
    footerDiscoveryBtn.addEventListener("click", function () {
      toggleLeadForm(true);
    });
    leadCancelBtn.addEventListener("click", function () {
      toggleLeadForm(false);
    });

    function getFriendlyChatError(statusCode) {
      if (statusCode === 429) {
        return "Anda mengirim pesan terlalu cepat. Mohon tunggu beberapa saat sebelum mencoba lagi.";
      }
      if (statusCode === 403) {
        return "Mohon maaf, layanan asisten tidak tersedia di halaman ini.";
      }
      return "Mohon maaf, saya sedang mengalami gangguan sementara. Silakan kirim ulang pesan Anda beberapa saat lagi.";
    }

    function getFriendlyLeadError(statusCode) {
      if (statusCode === 429) {
        return "Anda mengirim permintaan terlalu cepat. Mohon tunggu beberapa saat sebelum mencoba lagi.";
      }
      if (statusCode === 400 || statusCode === 422) {
        return "Mohon lengkapi nama dan kontak (email atau WhatsApp) Anda.";
      }
      return "Mohon maaf, permintaan Anda belum dapat diproses saat ini. Silakan coba lagi beberapa saat lagi.";
    }

    composeForm.addEventListener("submit", function (event) {
      event.preventDefault();
      if (isSending) return;
      var text = (composeInput.value || "").trim();
      if (!text) return;

      composeInput.value = "";
      messages.push({ role: "user", content: text });
      saveMessages(messages);
      isSending = true;
      sendBtn.disabled = true;
      renderMessages();

      fetch(apiBase + "/api/widget/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: widgetKey,
          session_id: sessionId,
          message: text,
        }),
      })
        .then(function (res) {
          if (!res.ok) {
            var httpErr = new Error("widget_chat_error");
            httpErr.status = res.status;
            throw httpErr;
          }
          return res.json();
        })
        .then(function (data) {
          if (data.session_id) {
            sessionId = data.session_id;
            try {
              window.localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
            } catch (e) {
              // Ignore
            }
          }
          messages.push({ role: "assistant", content: data.reply || "" });
          saveMessages(messages);
        })
        .catch(function (err) {
          var statusCode = err && typeof err.status === "number" ? err.status : 0;
          messages.push({
            role: "assistant",
            content: getFriendlyChatError(statusCode),
          });
          saveMessages(messages);
        })
        .finally(function () {
          isSending = false;
          sendBtn.disabled = false;
          renderMessages();
        });
    });

    leadCard.addEventListener("submit", function (event) {
      event.preventDefault();
      if (isSubmittingLead) return;

      var formData = new FormData(leadCard);
      var name = String(formData.get("name") || "").trim();
      var contactInfo = String(formData.get("contact_info") || "").trim();
      var company = String(formData.get("company") || "").trim();
      var notes = String(formData.get("notes") || "").trim();

      if (!name || !contactInfo) {
        leadErrorEl.textContent = "Name and Email / WhatsApp are required.";
        leadErrorEl.hidden = false;
        return;
      }

      isSubmittingLead = true;
      leadSubmitBtn.disabled = true;
      leadSubmitBtn.textContent = "Submitting...";
      leadErrorEl.hidden = true;

      fetch(apiBase + "/api/widget/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: widgetKey,
          session_id: sessionId,
          name: name,
          contact_info: contactInfo,
          company: company || null,
          notes: notes || null,
        }),
      })
        .then(function (res) {
          if (!res.ok) {
            var httpErr = new Error("widget_lead_error");
            httpErr.status = res.status;
            throw httpErr;
          }
          return res.json();
        })
        .then(function () {
          leadCard.reset();
          toggleLeadForm(false);
          messages.push({
            role: "assistant",
            content:
              "Thanks " +
              name +
              "! Your discovery request has been received. Our team will reach out via " +
              contactInfo +
              " shortly.",
          });
          saveMessages(messages);
          renderMessages();
        })
        .catch(function (err) {
          var statusCode = err && typeof err.status === "number" ? err.status : 0;
          leadErrorEl.textContent = getFriendlyLeadError(statusCode);
          leadErrorEl.hidden = false;
        })
        .finally(function () {
          isSubmittingLead = false;
          leadSubmitBtn.disabled = false;
          leadSubmitBtn.textContent = "Submit Request";
        });
    });
  }

  function init() {
    fetch(apiBase + "/api/widget/config?key=" + encodeURIComponent(widgetKey))
      .then(function (res) {
        if (!res.ok) return null;
        return res.json();
      })
      .then(function (config) {
        if (config && config.enabled) {
          mountWidget(config);
        }
      })
      .catch(function () {
        // Silently skip if widget config cannot be fetched
      });
  }

  if (document.body) {
    init();
  } else {
    document.addEventListener("DOMContentLoaded", init);
  }
})();
