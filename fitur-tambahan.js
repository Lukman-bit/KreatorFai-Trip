/* ==========================================================================
   MODUL EDIT DATA PESERTA & KEAMANAN - KREATORFAITRIP
   ========================================================================== */
(function () {
  "use strict";

  /* -------------------- 1. LAPISAN KEAMANAN SIBER -------------------- */
  // A. Cegah website dibuka di dalam iframe palsu (Anti-Clickjacking)
  if (window.top !== window.self) {
    try {
      window.top.location = window.self.location;
    } catch (e) {}
  }

  // B. Bersihkan teks dari kode berbahaya (Anti-XSS Injection)
  function sanitizeText(str) {
    return String(str || "")
      .replace(/[<>]/g, "")
      .replace(/javascript:/gi, "")
      .replace(/on\w+\s*=/gi, "")
      .trim();
  }

  // Otomatis bersihkan semua input saat peserta mengisi formulir pendaftaran
  document.addEventListener(
    "submit",
    function (e) {
      var form = e.target;
      if (!form) return;
      var inputs = form.querySelectorAll("input[type='text'], input[type='tel'], textarea");
      inputs.forEach(function (el) {
        el.value = sanitizeText(el.value);
      });
    },
    true
  );

  // C. Kunci Login Jika Salah Password 5 Kali (Anti-Brute Force)
  var LOCK_KEY = "kft_login_guard";
  function getGuard() {
    try {
      return JSON.parse(localStorage.getItem(LOCK_KEY)) || { fails: 0, lockUntil: 0 };
    } catch (e) {
      return { fails: 0, lockUntil: 0 };
    }
  }
  function saveGuard(data) {
    try {
      localStorage.setItem(LOCK_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  document.addEventListener(
    "submit",
    function (e) {
      var passField = e.target && e.target.querySelector("input[type='password']");
      if (!passField) return;

      var guard = getGuard();
      var now = Date.now();

      if (guard.lockUntil > now) {
        e.preventDefault();
        e.stopImmediatePropagation();
        var sisaDetik = Math.ceil((guard.lockUntil - now) / 1000);
        alert("Login dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam " + sisaDetik + " detik.");
        return;
      }

      setTimeout(function () {
        var masihMuncul = document.querySelector("input[type='password']");
        if (masihMuncul && masihMuncul.offsetParent !== null) {
          var g = getGuard();
          g.fails += 1;
          if (g.fails >= 5) {
            g.lockUntil = Date.now() + 5 * 60 * 1000;
            g.fails = 0;
            alert("Percobaan password salah 5 kali. Akses login dikunci 5 menit demi keamanan.");
          }
          saveGuard(g);
        } else {
          saveGuard({ fails: 0, lockUntil: 0 });
        }
      }, 450);
    },
    true
  );

  // D. Keluar Otomatis (Auto-Logout) Jika Admin Diam Selama 30 Menit
  var idleTimer;
  function resetIdleTimer() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      var loggedOut = false;
      Object.keys(sessionStorage).forEach(function (k) {
        if (/admin|auth|login/i.test(k)) {
          sessionStorage.removeItem(k);
          loggedOut = true;
        }
      });
      if (loggedOut) {
        alert("Sesi admin ditutup otomatis karena tidak ada aktivitas selama 30 menit.");
        window.location.reload();
      }
    }, 30 * 60 * 1000);
  }
  ["click", "keydown", "touchstart"].forEach(function (evt) {
    document.addEventListener(evt, resetIdleTimer, { passive: true });
  });
  resetIdleTimer();

  /* -------------------- 2. KONEKSI DATA & SPREADSHEET -------------------- */
  function findParticipantStore() {
    var keys = Object.keys(localStorage);
    for (var i = 0; i < keys.length; i++) {
      try {
        var parsed = JSON.parse(localStorage.getItem(keys[i]));
        if (
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed[0] &&
          typeof parsed[0] === "object" &&
          ("nik" in parsed[0] || "routeLabel" in parsed[0])
        ) {
          return { key: keys[i], list: parsed };
        }
      } catch (e) {}
    }
    return null;
  }

  function getWebhookUrl() {
    if (typeof DEFAULT_SHEET_URL !== "undefined" && DEFAULT_SHEET_URL) {
      return String(DEFAULT_SHEET_URL).trim();
    }
    var keys = Object.keys(localStorage);
    for (var i = 0; i < keys.length; i++) {
      var val = String(localStorage.getItem(keys[i]) || "");
      if (val.indexOf("https://script.google.com/") === 0) {
        return val.trim();
      }
    }
    return "";
  }

  function syncUpdateToSheet(updatedEntry) {
    var webhook = getWebhookUrl();
    if (!webhook) return;

    var payload = Object.assign({}, updatedEntry, {
      action: "update",
      apiKey: "KREATORFAITRIP_2026"
    });

    try {
      fetch(webhook, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(function () {});
    } catch (e) {}
  }

  /* -------------------- 3. TOMBOL & FORM EDIT PESERTA -------------------- */
  function injectEditFeature(modalContainer) {
    if (!modalContainer || modalContainer.querySelector("#kft-edit-wrapper")) return;

    var fullText = modalContainer.innerText || "";
    if (fullText.indexOf("Detail & Verifikasi Peserta") === -1) return;

    var nikMatch = fullText.match(/NIK SIMAKSI:\s*([0-9A-Za-z-]+)/i);
    var nameMatch = fullText.match(/Nama Lengkap:\s*(.+)/i);
    var store = findParticipantStore();
    if (!store) return;

    var idx = -1;
    if (nikMatch && nikMatch[1]) {
      var targetNik = nikMatch[1].trim();
      idx = store.list.findIndex(function (p) {
        return String(p.nik || "").trim() === targetNik;
      });
    }
    if (idx === -1 && nameMatch && nameMatch[1]) {
      var targetName = nameMatch[1].trim();
      idx = store.list.findIndex(function (p) {
        return String(p.name || "").trim() === targetName;
      });
    }
    if (idx === -1) return;

    var peserta = store.list[idx];

    // Cari baris "Bukti Transfer:" di dalam popup untuk meletakkan tombol edit tepat di bawahnya
    var allEls = modalContainer.querySelectorAll("p, div, li, span");
    var anchorEl = null;
    for (var i = 0; i < allEls.length; i++) {
      if (
        allEls[i].children.length === 0 &&
        allEls[i].textContent.indexOf("Bukti Transfer:") !== -1
      ) {
        anchorEl = allEls[i];
        break;
      }
    }
    if (!anchorEl) return;

    var wrapper = document.createElement("div");
    wrapper.id = "kft-edit-wrapper";
    wrapper.style.cssText =
      "margin: 12px 0 14px 0; padding-top: 10px; border-top: 1px dashed #cbd5e1;";

    var newProofName = peserta.proofName || "";
    var newProofData = peserta.proofData || "";

    wrapper.innerHTML =
      '<button type="button" id="kft-toggle-edit-btn" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid #3b82f6;background:#eff6ff;color:#1d4ed8;font-weight:600;font-size:13px;cursor:pointer;">' +
      "✏️ Edit Biodata, Paket & Bukti Transfer" +
      "</button>" +
      '<div id="kft-edit-panel" style="display:none;margin-top:10px;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:12.5px;max-height:52vh;overflow-y:auto;">' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div style="grid-column:1/-1;">' +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Nama Lengkap</label>' +
      '      <input type="text" id="kft-ed-name" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">NIK SIMAKSI (16 Digit)</label>' +
      '      <input type="text" id="kft-ed-nik" maxlength="16" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Jenis Kelamin</label>' +
      '      <select id="kft-ed-gender" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;">' +
      '        <option value="Laki-laki">Laki-laki</option>' +
      '        <option value="Perempuan">Perempuan</option>' +
      "      </select>" +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">No. WhatsApp</label>' +
      '      <input type="tel" id="kft-ed-wa" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Tanggal Trip</label>' +
      '      <input type="date" id="kft-ed-date" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      '    <div style="grid-column:1/-1;">' +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Alamat</label>' +
      '      <input type="text" id="kft-ed-address" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Nama Kontak Darurat</label>' +
      '      <input type="text" id="kft-ed-emname" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">No. HP Darurat</label>' +
      '      <input type="tel" id="kft-ed-emphone" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      '    <div style="grid-column:1/-1;">' +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Gunung & Jalur</label>' +
      '      <input type="text" id="kft-ed-route" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Paket Trip</label>' +
      '      <input type="text" id="kft-ed-pkg" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      "    <div>" +
      '      <label style="font-weight:600;display:block;margin-bottom:2px;">Tarif Paket (Rp)</label>' +
      '      <input type="number" id="kft-ed-price" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;" />' +
      "    </div>" +
      '    <div style="grid-column:1/-1;background:#fff;padding:8px;border:1px solid #e2e8f0;border-radius:6px;">' +
      '      <label style="font-weight:600;display:block;margin-bottom:4px;">Bukti Transfer: <span id="kft-ed-proof-label" style="font-weight:400;color:#475569;"></span></label>' +
      '      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">' +
      '        <input type="file" id="kft-ed-proof-file" accept="image/jpeg,image/png,image/webp" style="font-size:11.5px;max-width:210px;" />' +
      '        <button type="button" id="kft-ed-del-proof" style="padding:4px 8px;border-radius:6px;border:1px solid #ef4444;background:#fef2f2;color:#dc2626;font-size:11.5px;cursor:pointer;">Hapus Bukti</button>' +
      "      </div>" +
      "    </div>" +
      "  </div>" +
      '  <button type="button" id="kft-save-biodata-btn" style="margin-top:10px;width:100%;padding:9px;border:none;border-radius:8px;background:#0f172a;color:#fff;font-weight:600;cursor:pointer;">' +
      "    Simpan Perubahan Biodata" +
      "  </button>" +
      "</div>";

    anchorEl.parentNode.insertBefore(wrapper, anchorEl.nextSibling);

    wrapper.querySelector("#kft-ed-name").value = peserta.name || "";
    wrapper.querySelector("#kft-ed-nik").value = peserta.nik || "";
    wrapper.querySelector("#kft-ed-gender").value = peserta.gender || "Laki-laki";
    wrapper.querySelector("#kft-ed-wa").value = peserta.wa || "";
    wrapper.querySelector("#kft-ed-date").value = peserta.date || "";
    wrapper.querySelector("#kft-ed-address").value = peserta.address || "";
    wrapper.querySelector("#kft-ed-emname").value = peserta.emName || "";
    wrapper.querySelector("#kft-ed-emphone").value = peserta.emPhone || "";
    wrapper.querySelector("#kft-ed-route").value = peserta.routeLabel || "";
    wrapper.querySelector("#kft-ed-pkg").value = peserta.pkgType || "";
    wrapper.querySelector("#kft-ed-price").value = peserta.totalPrice || 0;
    wrapper.querySelector("#kft-ed-proof-label").textContent = newProofName || "Tidak ada";

    var toggleBtn = wrapper.querySelector("#kft-toggle-edit-btn");
    var editPanel = wrapper.querySelector("#kft-edit-panel");
    toggleBtn.addEventListener("click", function () {
      var isHidden = editPanel.style.display === "none";
      editPanel.style.display = isHidden ? "block" : "none";
      toggleBtn.textContent = isHidden
        ? "▲ Tutup Form Edit Biodata"
        : "✏️ Edit Biodata, Paket & Bukti Transfer";
    });

    // Validasi file bukti transfer (khusus gambar JPG/PNG/WEBP maksimal 2 MB)
    var fileInput = wrapper.querySelector("#kft-ed-proof-file");
    fileInput.addEventListener("change", function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var allowed = ["image/jpeg", "image/png", "image/webp"];
      if (allowed.indexOf(file.type) === -1) {
        alert("Format ditolak. Hanya boleh upload foto JPG, PNG, atau WEBP.");
        fileInput.value = "";
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        alert("Ukuran foto maksimal 2 MB.");
        fileInput.value = "";
        return;
      }
      var reader = new FileReader();
      reader.onload = function (ev) {
        newProofName = sanitizeText(file.name);
        newProofData = ev.target.result;
        wrapper.querySelector("#kft-ed-proof-label").textContent = newProofName + " (Baru)";
      };
      reader.readAsDataURL(file);
    });

    wrapper.querySelector("#kft-ed-del-proof").addEventListener("click", function () {
      newProofName = "";
      newProofData = "";
      fileInput.value = "";
      wrapper.querySelector("#kft-ed-proof-label").textContent = "Dihapus / Tidak ada";
    });

    wrapper.querySelector("#kft-save-biodata-btn").addEventListener("click", function () {
      var cleanNik = sanitizeText(wrapper.querySelector("#kft-ed-nik").value);
      if (cleanNik && !/^\d{16}$/.test(cleanNik)) {
        alert("NIK SIMAKSI harus 16 digit angka.");
        return;
      }

      var latestStore = findParticipantStore();
      if (!latestStore || !latestStore.list[idx]) return;

      var target = latestStore.list[idx];
      var oldNik = target.nik;

      target.name = sanitizeText(wrapper.querySelector("#kft-ed-name").value);
      target.nik = cleanNik;
      target.gender = sanitizeText(wrapper.querySelector("#kft-ed-gender").value);
      target.wa = sanitizeText(wrapper.querySelector("#kft-ed-wa").value);
      target.date = sanitizeText(wrapper.querySelector("#kft-ed-date").value);
      target.address = sanitizeText(wrapper.querySelector("#kft-ed-address").value);
      target.emName = sanitizeText(wrapper.querySelector("#kft-ed-emname").value);
      target.emPhone = sanitizeText(wrapper.querySelector("#kft-ed-emphone").value);
      target.routeLabel = sanitizeText(wrapper.querySelector("#kft-ed-route").value);
      target.pkgType = sanitizeText(wrapper.querySelector("#kft-ed-pkg").value);
      target.totalPrice = Number(wrapper.querySelector("#kft-ed-price").value) || 0;
      target.proofName = newProofName;
      if ("proofData" in target || newProofData) {
        target.proofData = newProofData;
      }
      target.oldNik = oldNik;

      localStorage.setItem(latestStore.key, JSON.stringify(latestStore.list));
      syncUpdateToSheet(target);

      if (typeof renderAll === "function") {
        renderAll();
      }

      alert("Data peserta berhasil diperbarui!");

      // Tutup popup otomatis agar tampilan langsung segar saat dibuka kembali
      var btns = modalContainer.querySelectorAll("button");
      for (var b = 0; b < btns.length; b++) {
        if (btns[b].textContent.trim() === "Tutup") {
          btns[b].click();
          break;
        }
      }
    });
  }

  var observer = new MutationObserver(function () {
    var modals = document.querySelectorAll("[role='dialog'], .modal, div");
    for (var i = 0; i < modals.length; i++) {
      var el = modals[i];
      if (
        el.offsetParent !== null &&
        el.textContent.indexOf("Detail & Verifikasi Peserta") !== -1 &&
        el.textContent.indexOf("Simpan Status Peserta") !== -1 &&
        el.querySelector("select")
      ) {
        injectEditFeature(el);
        break;
      }
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });
})();
