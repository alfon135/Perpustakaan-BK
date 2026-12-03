(() => {
  "use strict";

  const config = window.PUSTAKA_SUPABASE || {};
  const validConfig = Boolean(
    config.url && config.anonKey &&
    !config.url.includes("SUPABASE_PROJECT_URL") &&
    !config.anonKey.includes("SUPABASE_PUBLISHABLE")
  );
  const client = validConfig && window.supabase
    ? window.supabase.createClient(config.url, config.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;
  const categories = ["Teknologi & IT", "Sains", "Sosial", "Bahasa", "Agama", "Keterampilan"];
  const defaultSettings = {
    school_name: "SMK Bhina Karya Karanganyar",
    address: "SMK Bhina Karya Karanganyar, Karanganyar, Jawa Tengah",
    opening_hours: "Senin–Jumat · 07.00–15.00 WIB",
    announcement: "Selamat datang di Sistem Perpustakaan Sekolah.",
    theme: "light"
  };
  const state = {
    settings: { ...defaultSettings },
    books: [],
    news: [],
    works: [],
    loans: [],
    activeCategory: "",
    query: "",
    user: null,
    editRecord: null,
    editEntity: ""
  };

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const formatDate = value => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("id-ID", {
      day: "numeric", month: "short", year: "numeric"
    }).format(date);
  };
  const readableError = error => {
    const message = error && error.message ? error.message : "Terjadi kesalahan yang tidak diketahui.";
    if (/BOOK_NOT_AVAILABLE/.test(message)) return "Buku baru saja dipinjam pengguna lain. Silakan pilih buku lain.";
    if (/ADMIN_ACCESS_REQUIRED|not allowed|permission denied/i.test(message)) return "Akun ini tidak memiliki izin pengelola.";
    if (/Failed to fetch|NetworkError/i.test(message)) return "Tidak dapat terhubung ke Supabase. Periksa koneksi internet dan konfigurasi proyek.";
    return message;
  };

  let toastTimer;
  function showToast(message, type = "success") {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.dataset.type = type;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3600);
  }
  function setTheme(theme) {
    document.body.classList.toggle("dark-theme", theme === "dark");
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
      button.classList.toggle("active", button.dataset.themeChoice === theme);
    });
  }
  function getErrorMessage(error) {
    const element = document.getElementById("modal-error");
    if (!element) return;
    element.textContent = readableError(error);
    element.classList.remove("hidden");
  }
  function hideElement(element) {
    if (element) element.classList.add("hidden");
  }
  function showElement(element) {
    if (element) element.classList.remove("hidden");
  }

  function initPublicSite() {
    const year = document.getElementById("current-year");
    if (year) year.textContent = String(new Date().getFullYear());
    setTheme("light");
    bindPublicEvents();
    if (!client) {
      const notice = document.getElementById("connection-message");
      if (notice) {
        notice.textContent = "Supabase belum dikonfigurasi. Isi URL proyek dan publishable/anon key di supabase-config.js.";
        notice.classList.remove("hidden");
      }
      renderPublic();
      return;
    }
    loadPublicData();
    const observer = "IntersectionObserver" in window
      ? new IntersectionObserver(entries => {
          const entry = entries.filter(item => item.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
          if (entry) {
            document.querySelectorAll(".site-nav .nav-link").forEach(link => {
              link.classList.toggle("active", link.getAttribute("href") === `#${entry.target.id}`);
            });
          }
        }, { rootMargin: "-20% 0px -65% 0px", threshold: [0, .1, .3] })
      : null;
    if (observer) document.querySelectorAll("main section[id]").forEach(section => observer.observe(section));
  }

  function bindPublicEvents() {
    const searchForm = document.getElementById("catalog-search");
    if (searchForm) searchForm.addEventListener("submit", event => {
      event.preventDefault();
      state.query = document.getElementById("search-input").value.trim().toLocaleLowerCase("id-ID");
      state.activeCategory = "";
      renderBooks();
      document.getElementById("cari-buku").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.querySelectorAll("[data-category]").forEach(button => button.addEventListener("click", () => {
      state.activeCategory = button.dataset.category;
      state.query = "";
      const input = document.getElementById("search-input");
      if (input) input.value = "";
      renderBooks();
      document.getElementById("cari-buku").scrollIntoView({ behavior: "smooth", block: "start" });
    }));
    document.querySelectorAll("[data-focus-search]").forEach(button => button.addEventListener("click", () => {
      document.getElementById("beranda").scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => document.getElementById("search-input").focus(), 350);
    }));
    const reset = document.getElementById("reset-filter");
    if (reset) reset.addEventListener("click", () => {
      state.activeCategory = "";
      state.query = "";
      document.getElementById("search-input").value = "";
      renderBooks();
    });
    document.querySelectorAll(".site-nav a[href^='#']").forEach(link => link.addEventListener("click", () => {
      document.body.classList.remove("mobile-menu-open");
    }));
    const menuButton = document.querySelector("[data-mobile-menu]");
    if (menuButton) menuButton.addEventListener("click", () => {
      document.body.classList.toggle("mobile-menu-open");
    });
    document.addEventListener("click", handlePublicAction);
    document.addEventListener("submit", handlePublicSubmit);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closePublicModal();
    });
  }

  async function loadPublicData() {
    const queries = await Promise.all([
      client.from("books").select("*").order("created_at", { ascending: false }),
      client.from("news").select("*").order("published_at", { ascending: false }),
      client.from("works").select("*").order("created_at", { ascending: false }),
      client.from("library_settings").select("*").eq("id", 1).maybeSingle()
    ]);
    const [books, news, works, settings] = queries;
    const errors = queries.filter(result => result.error).map(result => result.error);
    state.books = books.data || [];
    state.news = news.data || [];
    state.works = works.data || [];
    if (settings.data) state.settings = { ...defaultSettings, ...settings.data };
    applyPublicSettings();
    renderPublic();
    const connection = document.getElementById("connection-message");
    if (errors.length && connection) {
      connection.textContent = `Sebagian data gagal dimuat dari Supabase: ${readableError(errors[0])}`;
      connection.classList.remove("hidden");
    } else if (connection) {
      connection.classList.add("hidden");
    }
  }

  function applyPublicSettings() {
    const setText = (id, value) => {
      const element = document.getElementById(id);
      if (element && value) element.textContent = value;
    };
    setText("brand-school", state.settings.school_name);
    setText("footer-school", state.settings.school_name);
    setText("announcement-text", state.settings.announcement);
    setText("feature-hours", state.settings.opening_hours);
    setText("library-hours", state.settings.opening_hours);
    setText("library-address", state.settings.address);
    const address = document.getElementById("library-address");
    if (address) address.style.whiteSpace = "pre-line";
    setTheme(state.settings.theme);
  }

  function renderPublic() {
    renderBooks();
    renderNewsAndWorks();
  }

  function renderBooks() {
    const grid = document.getElementById("book-list");
    if (!grid) return;
    const filtered = state.books.filter(book => {
      if (state.activeCategory && book.category !== state.activeCategory) return false;
      if (!state.query) return true;
      return [book.title, book.author, book.publisher, book.category, book.published_year]
        .join(" ").toLocaleLowerCase("id-ID").includes(state.query);
    });
    const empty = document.getElementById("book-empty");
    const isFiltered = Boolean(state.activeCategory || state.query);
    document.getElementById("book-summary").textContent = isFiltered
      ? `${filtered.length} buku ditemukan${state.activeCategory ? ` untuk kategori ${state.activeCategory}` : ""}${state.query ? ` dari pencarian “${state.query}”` : ""}.`
      : `${state.books.length} koleksi tersedia di katalog.`;
    document.getElementById("hero-book-count").textContent = String(state.books.length);
    document.getElementById("reset-filter").classList.toggle("hidden", !isFiltered);
    if (!filtered.length) {
      grid.innerHTML = "";
      empty.classList.remove("hidden");
      document.getElementById("book-empty-title").textContent = isFiltered ? "Buku tidak ditemukan" : "Belum ada buku di katalog";
      document.getElementById("book-empty-copy").textContent = isFiltered
        ? "Coba kata kunci atau kategori lain."
        : "Koleksi baru akan muncul di sini setelah ditambahkan pengelola.";
      return;
    }
    empty.classList.add("hidden");
    grid.innerHTML = filtered.map(book => {
      const color = coverColor(book.category);
      const monogram = (book.title || "BK").split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
      const isAvailable = book.status === "Tersedia";
      return `<article class="book-card">
        <div class="book-cover" style="--cover:${color}">
          <span class="cover-monogram">${escapeHtml(monogram)}</span>
          <div class="book-cover-content"><p class="book-cat">${escapeHtml(book.category)}</p><h3>${escapeHtml(book.title)}</h3><p class="book-year">${escapeHtml(book.published_year || "Koleksi sekolah")}</p></div>
        </div>
        <div class="book-card-info"><div class="book-card-meta"><div><p class="book-author">${escapeHtml(book.author)}</p><p class="book-publisher">${escapeHtml(book.publisher || book.category)}</p></div><span class="status-pill ${isAvailable ? "" : "borrowed"}">${escapeHtml(book.status || "Tersedia")}</span></div>
        <div class="book-card-actions"><button class="mini-button" data-book-detail="${escapeHtml(book.id)}">Detail</button>${isAvailable ? `<button class="mini-button" data-book-borrow="${escapeHtml(book.id)}">Pinjam</button>` : ""}</div></div>
      </article>`;
    }).join("");
  }

  function coverColor(category) {
    const colors = {
      "Teknologi & IT": "#3265c6", "Sains": "#178268", "Sosial": "#c66b35",
      "Bahasa": "#7050ba", "Agama": "#147e7a", "Keterampilan": "#b17b20"
    };
    return colors[category] || "#384e82";
  }

  function renderNewsAndWorks() {
    const newsList = document.getElementById("news-list");
    const workList = document.getElementById("work-list");
    if (!newsList || !workList) return;
    newsList.innerHTML = state.news.map(item => `<article class="news-card">
      <div class="news-accent">◷</div><div class="news-content"><small>${escapeHtml(formatDate(item.published_at))}</small><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.summary || item.body || "")}</p></div>
    </article>`).join("");
    workList.innerHTML = state.works.map(item => `<article class="editorial-card">
      <div class="editorial-art" aria-hidden="true">${escapeHtml(workIcon(item.work_type))}</div>
      <div class="editorial-content"><small>${escapeHtml(item.work_type)}${item.class_name ? ` · ${escapeHtml(item.class_name)}` : ""}</small><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.summary || "")}</p><p style="margin-top:7px">Karya: ${escapeHtml(item.creator)}</p></div>
    </article>`).join("");
    document.getElementById("news-empty").classList.toggle("hidden", state.news.length > 0);
    document.getElementById("work-empty").classList.toggle("hidden", state.works.length > 0);
  }

  function workIcon(type) {
    if (/teknologi|proyek/i.test(type || "")) return "⌘";
    if (/cerita|sastra|puisi/i.test(type || "")) return "❧";
    if (/seni|desain/i.test(type || "")) return "✳";
    return "✧";
  }

  function handlePublicAction(event) {
    const detail = event.target.closest("[data-book-detail]");
    if (detail) {
      const book = state.books.find(item => item.id === detail.dataset.bookDetail);
      if (book) openBookDetail(book);
      return;
    }
    const borrow = event.target.closest("[data-book-borrow]");
    if (borrow) {
      const book = state.books.find(item => item.id === borrow.dataset.bookBorrow);
      if (book) openBorrowForm(book);
      return;
    }
    if (event.target.closest("[data-close-public]")) closePublicModal();
  }

  function openPublicModal(content) {
    closePublicModal();
    const overlay = document.createElement("div");
    overlay.className = "modal-backdrop public-modal";
    overlay.id = "public-modal";
    overlay.innerHTML = `<section class="modal-card" role="dialog" aria-modal="true">${content}</section>`;
    overlay.addEventListener("click", event => {
      if (event.target === overlay) closePublicModal();
    });
    document.body.appendChild(overlay);
    const firstInput = overlay.querySelector("input,button");
    if (firstInput) firstInput.focus();
  }

  function closePublicModal() {
    const overlay = document.getElementById("public-modal");
    if (overlay) overlay.remove();
  }

  function openBookDetail(book) {
    openPublicModal(`<div class="modal-heading"><div><span class="eyebrow">DETAIL KOLEKSI</span><h2>${escapeHtml(book.title)}</h2></div><button class="modal-close" data-close-public aria-label="Tutup">×</button></div>
      <div class="public-detail"><div class="book-cover detail-cover" style="--cover:${coverColor(book.category)}"><span class="cover-monogram">${escapeHtml((book.title || "BK").slice(0, 2).toUpperCase())}</span><div class="book-cover-content"><p class="book-cat">${escapeHtml(book.category)}</p><h3>${escapeHtml(book.title)}</h3></div></div>
      <dl class="detail-grid"><div><dt>Penulis</dt><dd>${escapeHtml(book.author)}</dd></div><div><dt>Kategori</dt><dd>${escapeHtml(book.category)}</dd></div><div><dt>Penerbit</dt><dd>${escapeHtml(book.publisher || "—")}</dd></div><div><dt>Tahun terbit</dt><dd>${escapeHtml(book.published_year || "—")}</dd></div><div><dt>Status</dt><dd>${escapeHtml(book.status || "Tersedia")}</dd></div></dl>
      <div class="modal-actions"><button class="button button-quiet" data-close-public>Tutup</button>${book.status === "Tersedia" ? `<button class="button button-blue" data-book-borrow="${escapeHtml(book.id)}">Ajukan peminjaman</button>` : ""}</div></div>`);
  }

  function openBorrowForm(book) {
    openPublicModal(`<div class="modal-heading"><div><span class="eyebrow">PEMINJAMAN BUKU</span><h2>Ajukan peminjaman</h2></div><button class="modal-close" data-close-public aria-label="Tutup">×</button></div>
      <form id="public-loan-form" class="form-stack modal-form" data-book-id="${escapeHtml(book.id)}">
        <div class="loan-book-summary"><span class="loan-book-symbol">▤</span><span><b>${escapeHtml(book.title)}</b><small>${escapeHtml(book.author)}</small></span></div>
        <label>Nama siswa<input class="input" name="borrower_name" required maxlength="100" placeholder="Nama lengkap"></label>
        <div class="form-two"><label>Kelas<input class="input" name="grade" required maxlength="30" placeholder="Contoh: XI"></label><label>Jurusan<input class="input" name="major" required maxlength="80" placeholder="Contoh: TKJ"></label></div>
        <label>Durasi pinjam<select class="input" name="duration" required><option value="3">3 hari</option><option value="7" selected>7 hari</option><option value="14">14 hari</option></select></label>
        <p class="form-error hidden" id="public-loan-error"></p>
        <div class="modal-actions"><button type="button" class="button button-quiet" data-close-public>Batal</button><button type="submit" class="button button-blue">Kirim permintaan</button></div>
      </form>`);
  }

  async function handlePublicSubmit(event) {
    if (event.target.id !== "public-loan-form") return;
    event.preventDefault();
    if (!client) {
      const error = document.getElementById("public-loan-error");
      error.textContent = "Supabase belum dikonfigurasi.";
      error.classList.remove("hidden");
      return;
    }
    const form = event.target;
    const data = new FormData(form);
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    submit.textContent = "Mengirim...";
    const { error } = await client.rpc("request_book_loan", {
      p_book_id: form.dataset.bookId,
      p_borrower_name: data.get("borrower_name"),
      p_grade: data.get("grade"),
      p_major: data.get("major"),
      p_duration: Number(data.get("duration"))
    });
    if (error) {
      const message = document.getElementById("public-loan-error");
      message.textContent = readableError(error);
      message.classList.remove("hidden");
      submit.disabled = false;
      submit.textContent = "Kirim permintaan";
      return;
    }
    closePublicModal();
    showToast("Peminjaman berhasil diajukan.");
    await loadPublicData();
  }

  function initDashboard() {
    bindDashboardEvents();
    const year = document.getElementById("dashboard-year");
    if (year) year.textContent = String(new Date().getFullYear());
    const date = document.getElementById("today-date");
    if (date) date.textContent = new Intl.DateTimeFormat("id-ID", {
      weekday: "long", day: "numeric", month: "long", year: "numeric"
    }).format(new Date());
    setTheme("light");
    if (!client) {
      showLogin();
      document.getElementById("setup-notice").classList.remove("hidden");
      document.querySelectorAll("#login-form input, #login-form button").forEach(input => { input.disabled = true; });
      return;
    }
    client.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") {
        state.user = null;
        showLogin();
      }
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) {
        showLogin(readableError(error));
        return;
      }
      if (data.session) authorizeSession(data.session);
      else showLogin();
    });
    const loginForm = document.getElementById("login-form");
    loginForm.addEventListener("submit", async event => {
      event.preventDefault();
      const errorElement = document.getElementById("login-error");
      errorElement.classList.add("hidden");
      const data = new FormData(loginForm);
      const email = String(data.get("email") || "").trim().toLowerCase();
      if (!email.endsWith("@gmail.com")) {
        showLogin("Gunakan alamat Gmail dengan akhiran @gmail.com.");
        return;
      }
      const button = loginForm.querySelector('[type="submit"]');
      button.disabled = true;
      button.textContent = "Memeriksa akun...";
      const { data: result, error } = await client.auth.signInWithPassword({
        email, password: data.get("password")
      });
      button.disabled = false;
      button.innerHTML = "Masuk ke Dashboard <span>→</span>";
      if (error) {
        showLogin(readableError(error));
        return;
      }
      await authorizeSession(result.session);
    });
  }

  function showLogin(message = "") {
    document.getElementById("dashboard-shell").classList.add("hidden");
    document.getElementById("login-screen").classList.remove("hidden");
    const error = document.getElementById("login-error");
    if (message) {
      error.textContent = message;
      error.classList.remove("hidden");
    } else {
      error.classList.add("hidden");
    }
  }

  async function authorizeSession(session) {
    if (!session || !session.user) {
      showLogin();
      return;
    }
    const normalizedEmail = (session.user.email || "").trim().toLowerCase();
    if (!normalizedEmail.endsWith("@gmail.com")) {
      await rejectLoginSession("Gunakan akun Gmail dengan akhiran @gmail.com.");
      return;
    }
    if (!session.user.email_confirmed_at) {
      await rejectLoginSession("Verifikasi alamat Gmail melalui tautan yang dikirim ke email sebelum masuk.");
      return;
    }
    const { data, error } = await client.from("admin_users")
      .select("user_id").eq("user_id", session.user.id).maybeSingle();
    if (error) {
      showLogin(`Gagal memeriksa hak akses: ${readableError(error)}`);
      return;
    }
    if (!data) {
      await rejectLoginSession("Akun ini belum didaftarkan sebagai administrator.");
      return;
    }
    state.user = session.user;
    document.getElementById("login-screen").classList.add("hidden");
    document.getElementById("dashboard-shell").classList.remove("hidden");
    const email = session.user.email || "Pengelola";
    document.getElementById("admin-email").textContent = email;
    document.getElementById("admin-avatar").textContent = email.slice(0, 2).toUpperCase();
    document.getElementById("welcome-name").textContent = email.split("@")[0];
    await loadDashboardData();
  }

  async function rejectLoginSession(message) {
    const { error } = await client.auth.signOut({ scope: "local" });
    showLogin(error
      ? `${message} Sesi lokal gagal diakhiri: ${readableError(error)}`
      : message);
  }

  function bindDashboardEvents() {
    document.addEventListener("click", handleDashboardClick);
    document.addEventListener("submit", handleDashboardSubmit);
    const search = document.getElementById("admin-book-search");
    if (search) search.addEventListener("input", renderAdminBooks);
    const sidebarToggle = document.querySelector("[data-sidebar-toggle]");
    if (sidebarToggle) sidebarToggle.addEventListener("click", () => {
      document.getElementById("dashboard-sidebar").classList.toggle("sidebar-open");
    });
  }

  function handleDashboardClick(event) {
    const viewButton = event.target.closest("[data-view]");
    if (viewButton) {
      changeView(viewButton.dataset.view);
      document.getElementById("dashboard-sidebar").classList.remove("sidebar-open");
      return;
    }
    const createButton = event.target.closest("[data-create]");
    if (createButton) {
      openEntityModal(createButton.dataset.create);
      return;
    }
    const editButton = event.target.closest("[data-edit]");
    if (editButton) {
      const [entity, id] = editButton.dataset.edit.split(":");
      const record = state[entity].find(item => item.id === id);
      if (record) openEntityModal(entity, record);
      return;
    }
    const deleteButton = event.target.closest("[data-delete]");
    if (deleteButton) {
      const [entity, id] = deleteButton.dataset.delete.split(":");
      deleteRecord(entity, id);
      return;
    }
    const returnButton = event.target.closest("[data-return-loan]");
    if (returnButton) completeLoan(returnButton.dataset.returnLoan);
    if (event.target.closest("[data-close-modal]") || event.target.id === "entity-modal") closeEntityModal();
    const themeButton = event.target.closest("[data-theme-choice]");
    if (themeButton) updateTheme(themeButton.dataset.themeChoice);
  }

  async function handleDashboardSubmit(event) {
    if (event.target.id === "entity-form") {
      event.preventDefault();
      await saveEntity(event.target);
    }
    if (event.target.id === "site-settings-form") {
      event.preventDefault();
      await saveSiteSettings(event.target);
    }
  }

  function changeView(view) {
    const names = { overview: "Ringkasan", books: "Buku", loans: "Peminjaman", news: "Berita", works: "Karya", settings: "Pengaturan" };
    if (!names[view]) return;
    document.querySelectorAll(".dashboard-view").forEach(section => section.classList.toggle("active", section.id === `view-${view}`));
    document.querySelectorAll(".sidebar-link[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === view));
    document.getElementById("page-breadcrumb").textContent = names[view];
  }

  async function loadDashboardData() {
    const results = await Promise.all([
      client.from("books").select("*").order("created_at", { ascending: false }),
      client.from("news").select("*").order("published_at", { ascending: false }),
      client.from("works").select("*").order("created_at", { ascending: false }),
      client.from("loan_records").select("*").order("loaned_at", { ascending: false }),
      client.from("library_settings").select("*").eq("id", 1).maybeSingle()
    ]);
    const [books, news, works, loans, settings] = results;
    state.books = books.data || [];
    state.news = news.data || [];
    state.works = works.data || [];
    state.loans = loans.data || [];
    if (settings.data) state.settings = { ...defaultSettings, ...settings.data };
    setTheme(state.settings.theme);
    populateSettingsForm();
    renderDashboard();
    results.filter(result => result.error).forEach(result => showToast(readableError(result.error), "error"));
  }

  function renderDashboard() {
    const activeLoans = state.loans.filter(loan => loan.status === "Aktif");
    document.getElementById("stat-books").textContent = String(state.books.length);
    document.getElementById("stat-news").textContent = String(state.news.length);
    document.getElementById("stat-works").textContent = String(state.works.length);
    document.getElementById("stat-loans").textContent = String(activeLoans.length);
    document.getElementById("side-books-count").textContent = String(state.books.length);
    document.getElementById("side-news-count").textContent = String(state.news.length);
    document.getElementById("side-works-count").textContent = String(state.works.length);
    document.getElementById("side-loans-count").textContent = String(activeLoans.length);
    renderAdminBooks();
    renderAdminEditorial("news");
    renderAdminEditorial("works");
    renderAdminLoans();
    renderRecentContent();
  }

  function renderAdminBooks() {
    const body = document.getElementById("admin-books");
    if (!body) return;
    const query = (document.getElementById("admin-book-search")?.value || "").trim().toLocaleLowerCase("id-ID");
    const filtered = state.books.filter(book => [book.title, book.author, book.category].join(" ").toLocaleLowerCase("id-ID").includes(query));
    body.innerHTML = filtered.map(book => `<tr>
      <td><span class="table-book-title"><span class="table-book-mark">${escapeHtml((book.title || "BK").slice(0, 2).toUpperCase())}</span>${escapeHtml(book.title)}</span></td>
      <td>${escapeHtml(book.author)}</td><td>${escapeHtml(book.category)}</td><td>${escapeHtml(book.published_year || "—")}</td>
      <td><span class="status-pill ${book.status === "Tersedia" ? "" : "borrowed"}">${escapeHtml(book.status)}</span></td>
      <td><span class="table-actions"><button class="table-action" data-edit="books:${escapeHtml(book.id)}">Ubah</button><button class="table-action delete" data-delete="books:${escapeHtml(book.id)}">Hapus</button></span></td>
    </tr>`).join("");
    document.getElementById("admin-books-empty").classList.toggle("hidden", filtered.length > 0);
    document.getElementById("book-total-label").textContent = `${filtered.length} buku`;
  }

  function renderAdminEditorial(entity) {
    const items = state[entity];
    const container = document.getElementById(`admin-${entity}`);
    const empty = document.getElementById(`admin-${entity}-empty`);
    if (!container || !empty) return;
    container.innerHTML = items.map(item => {
      const label = entity === "news" ? "BERITA" : item.work_type;
      const description = entity === "news" ? item.summary || item.body : item.summary;
      const byline = entity === "news" ? formatDate(item.published_at) : [item.creator, item.class_name].filter(Boolean).join(" · ");
      return `<article class="manage-card"><div class="manage-card-top"><span class="manage-type">${escapeHtml(label)}</span><span class="manage-date">${escapeHtml(byline)}</span></div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(description || "Belum ada deskripsi.")}</p><div class="manage-card-actions"><button class="table-action" data-edit="${entity}:${escapeHtml(item.id)}">Ubah</button><button class="table-action delete" data-delete="${entity}:${escapeHtml(item.id)}">Hapus</button></div></article>`;
    }).join("");
    empty.classList.toggle("hidden", items.length > 0);
  }

  function renderAdminLoans() {
    const body = document.getElementById("admin-loans");
    if (!body) return;
    const activeLoans = state.loans.filter(loan => loan.status === "Aktif");
    body.innerHTML = state.loans.map(loan => `<tr>
      <td><span class="table-book-title">${escapeHtml(loan.borrower_name)}</span></td>
      <td>${escapeHtml(loan.book_title)}</td>
      <td>${escapeHtml(loan.grade)} · ${escapeHtml(loan.major)}</td>
      <td>${escapeHtml(formatDate(loan.loaned_at))}<small class="due-date">Batas: ${escapeHtml(formatDate(loan.due_at))}</small></td>
      <td><span class="status-pill ${loan.status === "Aktif" ? "borrowed" : ""}">${escapeHtml(loan.status)}</span></td>
      <td>${loan.status === "Aktif" ? `<span class="table-actions"><button class="table-action" data-return-loan="${escapeHtml(loan.id)}">Tandai kembali</button></span>` : ""}</td>
    </tr>`).join("");
    document.getElementById("admin-loans-empty").classList.toggle("hidden", state.loans.length > 0);
  }

  function renderRecentContent() {
    const container = document.getElementById("recent-content");
    const empty = document.getElementById("recent-empty");
    const items = [
      ...state.books.map(item => ({ title: item.title, date: item.created_at, icon: "▤", kind: "Buku" })),
      ...state.news.map(item => ({ title: item.title, date: item.created_at || item.published_at, icon: "◷", kind: "Berita" })),
      ...state.works.map(item => ({ title: item.title, date: item.created_at, icon: "✳", kind: "Karya" }))
    ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 5);
    container.innerHTML = items.map(item => `<div class="recent-row"><span class="recent-row-icon">${item.icon}</span><span><b>${escapeHtml(item.title)}</b><small>${escapeHtml(item.kind)} · ${escapeHtml(formatDate(item.date))}</small></span></div>`).join("");
    empty.classList.toggle("hidden", items.length > 0);
  }

  const entityDefinitions = {
    books: {
      title: "buku", plural: "Buku", table: "books",
      fields: [
        { name: "title", label: "Judul buku", type: "text", required: true },
        { name: "author", label: "Penulis", type: "text", required: true },
        { name: "category", label: "Kategori", type: "select", required: true, options: categories },
        { name: "publisher", label: "Penerbit", type: "text" },
        { name: "published_year", label: "Tahun terbit", type: "number", min: 1000, max: 2100 },
        { name: "isbn", label: "ISBN", type: "text" },
        { name: "status", label: "Status", type: "select", options: ["Tersedia", "Dipinjam"] }
      ]
    },
    news: {
      title: "berita", plural: "Berita", table: "news",
      fields: [
        { name: "title", label: "Judul berita", type: "text", required: true },
        { name: "summary", label: "Ringkasan", type: "textarea", required: true, rows: 2 },
        { name: "body", label: "Isi berita lengkap", type: "textarea", rows: 5 },
        { name: "published_at", label: "Tanggal terbit", type: "date", required: true }
      ]
    },
    works: {
      title: "karya", plural: "Karya Siswa & Guru", table: "works",
      fields: [
        { name: "title", label: "Judul karya", type: "text", required: true },
        { name: "creator", label: "Nama siswa / guru", type: "text", required: true },
        { name: "work_type", label: "Jenis karya", type: "select", required: true, options: ["Cerita pendek", "Puisi", "Artikel", "Proyek teknologi", "Seni & desain", "Lainnya"] },
        { name: "class_name", label: "Kelas / bidang", type: "text" },
        { name: "summary", label: "Deskripsi singkat", type: "textarea", required: true, rows: 3 }
      ]
    }
  };

  function openEntityModal(entity, record = null) {
    const definition = entityDefinitions[entity];
    if (!definition) return;
    state.editEntity = entity;
    state.editRecord = record;
    document.getElementById("entity-modal-kicker").textContent = record ? "PERBARUI KONTEN" : "KONTEN BARU";
    document.getElementById("entity-modal-title").textContent = `${record ? "Ubah" : entity === "news" ? "Tulis" : "Tambah"} ${definition.title}`;
    document.getElementById("entity-submit").textContent = record ? "Simpan perubahan" : "Simpan";
    document.getElementById("entity-fields").innerHTML = definition.fields.map(field => renderField(field, record?.[field.name])).join("");
    document.getElementById("modal-error").classList.add("hidden");
    document.getElementById("entity-modal").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    const first = document.querySelector("#entity-fields input, #entity-fields textarea, #entity-fields select");
    if (first) first.focus();
  }

  function renderField(field, value) {
    const required = field.required ? "required" : "";
    const safeValue = escapeHtml(value ?? "");
    if (field.type === "select") {
      const options = field.options.map(option => `<option value="${escapeHtml(option)}" ${value === option ? "selected" : ""}>${escapeHtml(option)}</option>`).join("");
      return `<label>${escapeHtml(field.label)}<select class="input" name="${field.name}" ${required}><option value="">Pilih ${escapeHtml(field.label.toLocaleLowerCase("id-ID"))}</option>${options}</select></label>`;
    }
    if (field.type === "textarea") {
      return `<label>${escapeHtml(field.label)}<textarea class="input" name="${field.name}" rows="${field.rows || 3}" ${required}>${safeValue}</textarea></label>`;
    }
    const numberBounds = field.type === "number" ? `min="${field.min}" max="${field.max}"` : "";
    return `<label>${escapeHtml(field.label)}<input class="input" type="${field.type}" name="${field.name}" value="${safeValue}" ${numberBounds} ${required}></label>`;
  }

  function closeEntityModal() {
    const modal = document.getElementById("entity-modal");
    if (!modal) return;
    modal.classList.add("hidden");
    document.body.style.overflow = "";
    state.editRecord = null;
    state.editEntity = "";
  }

  async function saveEntity(form) {
    const entity = state.editEntity;
    const definition = entityDefinitions[entity];
    if (!definition || !state.user) return;
    const submit = document.getElementById("entity-submit");
    const error = document.getElementById("modal-error");
    error.classList.add("hidden");
    submit.disabled = true;
    submit.textContent = "Menyimpan...";
    const values = Object.fromEntries(new FormData(form).entries());
    if (entity === "books") {
      values.published_year = values.published_year ? Number(values.published_year) : null;
    }
    let request = client.from(definition.table);
    if (state.editRecord) {
      request = request.update({ ...values, updated_at: new Date().toISOString() }).eq("id", state.editRecord.id);
    } else {
      request = request.insert({ ...values, created_by: state.user.id });
    }
    const { error: saveError } = await request;
    submit.disabled = false;
    submit.textContent = state.editRecord ? "Simpan perubahan" : "Simpan";
    if (saveError) {
      getErrorMessage(saveError);
      return;
    }
    const created = !state.editRecord;
    closeEntityModal();
    await loadDashboardData();
    showToast(`${definition.plural} berhasil ${created ? "ditambahkan" : "diperbarui"}.`);
  }

  async function deleteRecord(entity, id) {
    const definition = entityDefinitions[entity];
    if (!definition) return;
    const record = state[entity].find(item => item.id === id);
    if (!record || !window.confirm(`Hapus ${definition.title} “${record.title}”? Tindakan ini tidak dapat dibatalkan.`)) return;
    const { error } = await client.from(definition.table).delete().eq("id", id);
    if (error) {
      showToast(`Tidak dapat menghapus ${definition.title}: ${readableError(error)}`, "error");
      return;
    }
    await loadDashboardData();
    showToast(`${definition.plural} berhasil dihapus.`);
  }

  async function completeLoan(id) {
    if (!window.confirm("Tandai peminjaman ini sudah dikembalikan?")) return;
    const { error } = await client.rpc("complete_book_loan", { p_loan_id: id });
    if (error) {
      showToast(`Peminjaman tidak dapat diperbarui: ${readableError(error)}`, "error");
      return;
    }
    await loadDashboardData();
    showToast("Buku ditandai sudah dikembalikan.");
  }

  function populateSettingsForm() {
    const form = document.getElementById("site-settings-form");
    if (!form) return;
    Object.keys(defaultSettings).forEach(key => {
      const input = form.elements.namedItem(key);
      if (input && key !== "theme") input.value = state.settings[key] || "";
    });
  }

  async function saveSiteSettings(form) {
    const data = new FormData(form);
    const values = {
      school_name: String(data.get("school_name")).trim(),
      address: String(data.get("address") || "").trim(),
      opening_hours: String(data.get("opening_hours") || "").trim(),
      announcement: String(data.get("announcement") || "").trim(),
      updated_at: new Date().toISOString()
    };
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    const { data: updated, error } = await client.from("library_settings")
      .update(values).eq("id", 1).select("*").single();
    button.disabled = false;
    const message = document.getElementById("settings-message");
    if (error) {
      message.textContent = readableError(error);
      message.style.color = "#bd3440";
      return;
    }
    state.settings = { ...state.settings, ...updated };
    message.textContent = "Informasi perpustakaan tersimpan.";
    message.style.color = "";
    showToast("Pengaturan situs berhasil disimpan.");
  }

  async function updateTheme(theme) {
    if (!["light", "dark"].includes(theme)) return;
    const { data, error } = await client.from("library_settings")
      .update({ theme, updated_at: new Date().toISOString() }).eq("id", 1).select("*").single();
    if (error) {
      showToast(`Tema tidak dapat disimpan: ${readableError(error)}`, "error");
      return;
    }
    state.settings = { ...state.settings, ...data };
    setTheme(theme);
    showToast(`Tema ${theme === "dark" ? "gelap" : "terang"} diterapkan.`);
  }

  async function logout() {
    const { error } = await client.auth.signOut();
    if (error) {
      showToast(`Tidak dapat keluar: ${readableError(error)}`, "error");
      return;
    }
    showLogin();
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (document.body.classList.contains("public-page")) initPublicSite();
    if (document.body.classList.contains("dashboard-page")) initDashboard();
  });
  const logoutButton = document.getElementById("logout-button");
  if (logoutButton) logoutButton.addEventListener("click", logout);
})();
