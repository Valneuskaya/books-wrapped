(() => {
  const STORAGE_KEY = "books-wrapped-library-v1";
  const currentYear = new Date().getFullYear();
  const countryAliases = makeCountryAliases();
  const form = document.querySelector("#book-form");
  const titleInput = document.querySelector("#title");
  const authorInput = document.querySelector("#author");
  const finishedInput = document.querySelector("#finished");
  const bulkMonthInput = document.querySelector("#bulk-month");
  const bulkBooksInput = document.querySelector("#bulk-books");
  const bulkAddButton = document.querySelector("#bulk-add");
  const bulkMessage = document.querySelector("#bulk-message");
  const genresInput = document.querySelector("#genres");
  const settingsInput = document.querySelector("#settings");
  const yearSelect = document.querySelector("#year-select");
  const bookList = document.querySelector("#book-list");
  const emptyState = document.querySelector("#empty-state");
  const formMessage = document.querySelector("#form-message");
  const formTitle = document.querySelector("#form-title");
  const submitLabel = document.querySelector("#submit-label");
  const cancelEditButton = document.querySelector("#cancel-edit");
  const exportMessage = document.querySelector("#export-message");
  const overviewMode = document.querySelector("#overview-mode");
  const downloadCardsButton = document.querySelector("#download-cards");
  const downloadLabel = document.querySelector("#download-label");
  const shareCardsButton = document.querySelector("#share-cards");
  const telegramInitData = window.Telegram?.WebApp?.initData || "";
  const cloudMode = Boolean(telegramInitData);
  let books = cloudMode ? [] : loadBooks();
  const repairedLocalSettings = !cloudMode && repairBookMetadata(books);
  let selectedYear = currentYear;
  let editingId = null;
  let cloudReady = !cloudMode;

  if (window.Telegram?.WebApp) {
    window.Telegram.WebApp.ready();
    window.Telegram.WebApp.expand();
  }
  if (cloudMode) downloadLabel.textContent = "Send cards to Telegram";

  finishedInput.value = thisMonth();
  bulkMonthInput.value = thisMonth();
  if (cloudMode) {
    setAppBusy(true);
    formMessage.textContent = "Loading your reading list…";
    loadCloudBooks();
  } else {
    if (repairedLocalSettings) saveBooks().catch(() => {});
    refresh();
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    const finished = finishedInput.value;
    if (!title || !finished) return;
    const existingBook = editingId ? books.find((book) => book.id === editingId) : null;
    const storedFinished = existingBook && existingBook.finished.slice(0, 7) === finished && /^\d{4}-\d{2}-\d{2}$/.test(existingBook.finished)
      ? existingBook.finished
      : finished;
    const nextBook = {
      id: editingId || makeId(), title, author: authorInput.value.trim(), finished: storedFinished,
      genres: splitTags(genresInput.value), settings: splitTags(settingsInput.value),
    };
    const duplicate = books.find((book) => book.id !== editingId && sameBook(book, nextBook));
    if (duplicate) {
      selectedYear = Number(duplicate.finished.slice(0, 4));
      refresh();
      const author = duplicate.author ? ` by ${duplicate.author}` : "";
      formMessage.textContent = `“${duplicate.title}”${author} is already on your list (${formatDate(duplicate.finished)}). Edit that entry instead.`;
      return;
    }
    const previousBooks = books.slice();
    if (editingId) books = books.map((book) => book.id === editingId ? nextBook : book);
    else books.push(nextBook);
    selectedYear = Number(finished.slice(0, 4));
    try { await saveBooks(); }
    catch (error) {
      books = previousBooks;
      refresh();
      formMessage.textContent = error.message || "Could not save your book.";
      return;
    }
    const wasEditing = Boolean(editingId);
    clearEditor();
    formMessage.textContent = wasEditing ? "Book updated." : "Added to your reading list.";
    refresh();
    titleInput.focus();
  });

  bulkAddButton.addEventListener("click", async () => {
    const month = bulkMonthInput.value;
    const rows = bulkBooksInput.value.split(/\r?\n/).map((value, index) => ({ value: value.trim(), line: index + 1 })).filter((row) => row.value);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      bulkMessage.textContent = "Choose the month and year these books were finished.";
      return;
    }
    if (!rows.length) {
      bulkMessage.textContent = "Paste at least one book, one per line.";
      return;
    }

    const parsed = [];
    const errors = [];
    rows.forEach(({ value, line }) => {
      const parsedLine = parseBookLine(value);
      if (!parsedLine) {
        errors.push(`Line ${line}: include an author and title, such as Author - Title or Author “Title”.`);
        return;
      }
      parsed.push({
        id: makeId(), author: parsedLine.author.slice(0, 100), title: parsedLine.title.slice(0, 120),
        finished: month, genres: parsedLine.genre ? [parsedLine.genre.slice(0, 80)] : [],
        settings: parsedLine.setting ? [parsedLine.setting.slice(0, 80)] : [],
      });
    });
    if (errors.length) {
      bulkMessage.textContent = errors.slice(0, 4).join(" ") + (errors.length > 4 ? ` And ${errors.length - 4} more.` : "");
      return;
    }

    const uniqueBooks = [];
    let skippedDuplicates = 0;
    parsed.forEach((book) => {
      if (books.some((existing) => sameBook(existing, book)) || uniqueBooks.some((existing) => sameBook(existing, book))) {
        skippedDuplicates += 1;
      } else uniqueBooks.push(book);
    });
    if (!uniqueBooks.length) {
      bulkMessage.textContent = `All ${skippedDuplicates} ${skippedDuplicates === 1 ? "book is" : "books are"} already on your list. Nothing was added.`;
      return;
    }

    const previousBooks = books.slice();
    books.push(...uniqueBooks);
    selectedYear = Number(month.slice(0, 4));
    bulkAddButton.disabled = true;
    try {
      await saveBooks();
      bulkBooksInput.value = "";
      const added = `Added ${uniqueBooks.length} ${uniqueBooks.length === 1 ? "book" : "books"} for ${formatMonth(month)}.`;
      const skipped = skippedDuplicates ? ` Skipped ${skippedDuplicates} duplicate ${skippedDuplicates === 1 ? "entry" : "entries"}.` : "";
      bulkMessage.textContent = added + skipped;
      refresh();
    } catch (error) {
      books = previousBooks;
      refresh();
      bulkMessage.textContent = error.message || "Could not save these books.";
    } finally {
      bulkAddButton.disabled = false;
    }
  });

  yearSelect.addEventListener("change", () => { selectedYear = Number(yearSelect.value); refresh(); });
  cancelEditButton.addEventListener("click", () => { clearEditor(); formMessage.textContent = "Edit cancelled."; });
  downloadCardsButton.addEventListener("click", async () => {
    await withExportState(async () => {
      const files = await makeCardFiles();
      if (cloudMode) {
        await sendCardsToTelegram(files);
        exportMessage.textContent = "Your recap cards were sent to the bot chat. Open Telegram to save them.";
      } else {
        downloadFiles(files);
        exportMessage.textContent = `Downloaded ${files.length} recap cards.`;
      }
    });
  });
  shareCardsButton.addEventListener("click", async () => {
    await withExportState(async () => {
      const files = await makeCardFiles();
      if (navigator.share && navigator.canShare?.({ files })) {
        try {
          await navigator.share({ files, title: `Books Wrapped ${selectedYear}` });
          exportMessage.textContent = "Your recap cards are ready to share.";
        } catch (error) {
          if (error.name !== "AbortError") throw error;
        }
      } else {
        if (cloudMode) {
          await sendCardsToTelegram(files);
          exportMessage.textContent = "Your recap cards were sent to the bot chat. Open Telegram to save them.";
        } else {
          downloadFiles(files);
          exportMessage.textContent = "File sharing isn’t available here, so the cards were downloaded instead.";
        }
      }
    });
  });
  bookList.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-delete], button[data-edit]");
    if (!button) return;
    if (button.dataset.edit) {
      const book = books.find((entry) => entry.id === button.dataset.edit);
      if (book) beginEdit(book);
      return;
    }
    const previousBooks = books;
    books = books.filter((book) => book.id !== button.dataset.delete);
    if (editingId === button.dataset.delete) clearEditor();
    try { await saveBooks(); }
    catch (error) {
      books = previousBooks;
      refresh();
      formMessage.textContent = error.message || "Could not remove your book.";
      return;
    }
    formMessage.textContent = "Book removed.";
    refresh();
  });

  function loadBooks() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(data) ? data.filter((book) => book && typeof book.id === "string" && typeof book.title === "string" && /^(\d{4}-\d{2}|\d{4}-\d{2}-\d{2})$/.test(book.finished)) : [];
    } catch { return []; }
  }

  async function saveBooks() {
    if (cloudMode) {
      const response = await fetch("/.netlify/functions/library", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `tma ${telegramInitData}` },
        body: JSON.stringify({ books }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not sync your reading list.");
      return;
    }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(books)); }
    catch { throw new Error("Could not save on this device. Check your browser storage settings."); }
  }

  async function loadCloudBooks() {
    try {
      const response = await fetch("/.netlify/functions/library", {
        headers: { Authorization: `tma ${telegramInitData}` },
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not load your reading list.");
      books = Array.isArray(result.books) ? result.books : [];
      const repairedSettings = repairBookMetadata(books);
      cloudReady = true;
      formMessage.textContent = "Your list is saved to your Telegram account.";
      if (repairedSettings) {
        try { await saveBooks(); }
        catch { formMessage.textContent = "Some older book tags were corrected, but haven’t synced yet. Try making a change while online."; }
      }
    } catch (error) {
      formMessage.textContent = error.message || "Could not load your reading list. Reopen the app and try again.";
    } finally {
      refresh();
      setAppBusy(!cloudReady);
    }
  }

  function setAppBusy(busy) {
    [...form.elements].forEach((element) => { element.disabled = busy; });
    bulkMonthInput.disabled = busy;
    bulkBooksInput.disabled = busy;
    bulkAddButton.disabled = busy;
    yearSelect.disabled = busy;
    downloadCardsButton.disabled = busy;
    shareCardsButton.disabled = busy;
  }

  function splitTags(value) { return value.split(",").map((part) => part.trim()).filter(Boolean).slice(0, 12); }
  function makeId() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }

  function normalizeBookText(value) {
    return String(value || "").normalize("NFKC")
      .toLocaleLowerCase()
      .replace(/ё/g, "е")
      .replace(/^\s*\d+\s*[.)]\s*/, "")
      .replace(/[^\p{L}\p{N}]/gu, "");
  }

  function sameBook(first, second) {
    const firstTitle = normalizeBookText(first.title);
    if (!firstTitle || firstTitle !== normalizeBookText(second.title)) return false;
    const firstAuthor = normalizeBookText(first.author);
    const secondAuthor = normalizeBookText(second.author);
    return !firstAuthor || !secondAuthor || firstAuthor === secondAuthor;
  }

  function parseBookLine(rawLine) {
    const line = rawLine.trim()
      .replace(/^(?:(?:\d+\s*[.)]|[-*•])\s*)+/, "")
      .replace(/\s*\([^()]*\)\s*$/, "")
      .trim();
    if (!line) return null;
    const quotedTitle = line.match(/^(.+?)\s*(?:«([^»]+)»|“([^”]+)”|"([^"]+)"|‘([^’]+)’)(?:\s*(.*))?$/);
    if (quotedTitle) {
      const title = quotedTitle[2] || quotedTitle[3] || quotedTitle[4] || quotedTitle[5];
      return makeParsedBook(quotedTitle[1], title, quotedTitle[6] || "");
    }

    const separatedTitle = line.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (separatedTitle) {
      const body = separatedTitle[2].replace(/\s*\([^()]*\)(?=\s*(?:[,;]|$))/g, "");
      const parts = body.split(/\s*[,;]\s*/);
      return makeParsedBook(separatedTitle[1], parts[0], parts.slice(1).join(","));
    }
    return null;
  }

  function makeParsedBook(author, title, metadata) {
    const cleanedMetadata = metadata.replace(/\s*\([^()]*\)/g, "");
    const details = cleanedMetadata.replace(/^[,;\s]+|[,;\s]+$/g, "").split(/\s*[,;]\s*/).map((part) => part.trim()).filter(Boolean);
    const cleanAuthor = author.replace(/[\s:—–-]+$/, "").trim();
    const cleanTitle = title.trim();
    if (!cleanAuthor || !cleanTitle) return null;
    let genre = "";
    let setting = "";
    const labeled = details.map((detail) => detail.match(/^(genre|жанр|place|setting|место(?: действия)?|страна)\s*:\s*(.+)$/i));
    if (labeled.some(Boolean)) {
      details.forEach((detail, index) => {
        const match = labeled[index];
        if (!match) {
          if (isCountryName(detail)) setting = detail;
          else if (!genre) genre = detail;
          else if (!setting) setting = detail;
          return;
        }
        const type = match[1].toLocaleLowerCase();
        if (type === "genre" || type === "жанр") genre = match[2].trim();
        else setting = match[2].trim();
      });
    } else if (details.length === 1 && isCountryName(details[0])) {
      setting = details[0];
    } else {
      genre = details[0] || "";
      setting = details[1] || "";
    }
    return { author: cleanAuthor, title: cleanTitle, genre, setting };
  }

  function makeCountryAliases() {
    const codes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
    const aliases = new Map();
    for (const locale of ["en", "ru"]) {
      try {
        const names = new Intl.DisplayNames([locale], { type: "region" });
        codes.forEach((code) => {
          const name = names.of(code);
          if (name && name !== code) aliases.set(normalizeSetting(name), code);
        });
      } catch { /* Keep explicit aliases available in older browsers. */ }
    }
    [
      ["Japan", "JP"], ["Япония", "JP"], ["Norway", "NO"], ["Норвегия", "NO"],
      ["USA", "US"], ["U.S.A.", "US"], ["US", "US"], ["США", "US"],
      ["UK", "GB"], ["U.K.", "GB"], ["Great Britain", "GB"], ["Великобритания", "GB"],
      ["Russia", "RU"], ["Россия", "RU"], ["Российская Федерация", "RU"],
      ["South Korea", "KR"], ["Южная Корея", "KR"], ["North Korea", "KP"], ["Северная Корея", "KP"],
    ].forEach(([name, code]) => aliases.set(normalizeSetting(name), code));
    return aliases;
  }

  function normalizeSetting(value) {
    return String(value).normalize("NFKC").trim().toLocaleLowerCase().replace(/ё/g, "е");
  }

  function isCountryName(value) {
    return countryAliases.has(normalizeSetting(value));
  }

  function settingKey(label) {
    return countryAliases.get(normalizeSetting(label)) || normalizeSetting(label);
  }

  function repairBookMetadata(entries) {
    let changed = false;
    entries.forEach((book) => {
      const genres = book.genres || [];
      const settings = book.settings || [];
      if (!settings.length && genres.length) {
        const places = genres.filter(isCountryName);
        if (places.length) {
          book.genres = genres.filter((genre) => !isCountryName(genre));
          book.settings = places;
          changed = true;
          return;
        }
      }

      const listeningNotes = genres.filter((genre) => /^(?:audio|audiobook|reread|re-read|audio\s+reread|reread\s+audio)$/i.test(String(genre).replace(/[()]/g, "").trim()));
      if (!listeningNotes.length) return;
      book.genres = genres.filter((genre) => !listeningNotes.includes(genre));
      if (!book.genres.length && settings.length && !settings.some(isCountryName)) {
        book.genres = settings;
        book.settings = [];
      }
      changed = true;
    });
    return changed;
  }

  function beginEdit(book) {
    editingId = book.id;
    titleInput.value = book.title;
    authorInput.value = book.author || "";
    finishedInput.value = book.finished.slice(0, 7);
    genresInput.value = (book.genres || []).join(", ");
    settingsInput.value = (book.settings || []).join(", ");
    formTitle.textContent = "Edit this book";
    submitLabel.textContent = "Save changes";
    cancelEditButton.hidden = false;
    formMessage.textContent = "Update the details, then save your changes.";
    form.scrollIntoView({ behavior: "smooth", block: "center" });
    titleInput.focus({ preventScroll: true });
  }

  function clearEditor() {
    editingId = null;
    form.reset();
    finishedInput.value = thisMonth();
    formTitle.textContent = "Add a finished book";
    submitLabel.textContent = "Add to my reading list";
    cancelEditButton.hidden = true;
  }

  function refresh() {
    const years = [...new Set([currentYear, ...books.map((book) => Number(book.finished.slice(0, 4)))])].sort((a, b) => b - a);
    if (!years.includes(selectedYear)) selectedYear = years[0];
    yearSelect.replaceChildren(...years.map((year) => {
      const option = document.createElement("option");
      option.value = String(year); option.textContent = String(year); option.selected = year === selectedYear;
      return option;
    }));
    const yearBooks = books.filter((book) => Number(book.finished.slice(0, 4)) === selectedYear).sort((a, b) => b.finished.localeCompare(a.finished));
    renderSummary(yearBooks);
    renderBookList(yearBooks);
    document.querySelector("#list-count").textContent = `${books.length} ${books.length === 1 ? "book" : "books"}`;
  }

  function renderSummary(yearBooks) {
    document.querySelector("#cover-year").textContent = String(selectedYear);
    document.querySelector("#book-total").textContent = String(yearBooks.length);
    document.querySelector("#cover-title").textContent = yearBooks.length ? "A shelf full of somewhere." : "Every story starts somewhere.";
    document.querySelector("#cover-caption").textContent = yearBooks.length
      ? `You finished ${yearBooks.length} ${yearBooks.length === 1 ? "book" : "books"} this year. Here’s where they took you.`
      : "Add your first finished book to begin your recap.";

    const genres = tally(yearBooks.flatMap((book) => book.genres || []));
    const settings = tally(yearBooks.flatMap((book) => book.settings || []), settingKey);
    const topGenre = genres[0]; const topSetting = settings[0];
    document.querySelector("#top-genre").textContent = topGenre?.label || "Your next favorite";
    document.querySelector("#genre-support").textContent = topGenre ? `${topGenre.count} ${topGenre.count === 1 ? "book" : "books"} tagged ${topGenre.label}.` : "Add genres to your books to see what you loved most.";
    document.querySelector("#genre-count").textContent = topGenre ? String(topGenre.count) : "—";
    document.querySelector("#top-setting").textContent = topSetting?.label || "Somewhere wonderful";
    document.querySelector("#setting-support").textContent = topSetting ? `${topSetting.count} ${topSetting.count === 1 ? "story" : "stories"} brought you here.` : "Add a setting to a book to start your story map.";
    document.querySelector("#setting-count").textContent = topSetting ? String(topSetting.count) : "—";
  }

  function tally(values, keyFor = (label) => label.toLocaleLowerCase()) {
    const counts = new Map();
    values.forEach((value) => {
      const label = String(value).trim(); if (!label) return;
      const key = keyFor(label);
      if (counts.has(key)) counts.get(key).count += 1;
      else counts.set(key, { label, count: 1 });
    });
    return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }

  function renderBookList(yearBooks) {
    bookList.replaceChildren();
    emptyState.hidden = yearBooks.length > 0;
    yearBooks.forEach((book) => {
      const item = document.createElement("li"); item.className = "book-row";
      const spine = document.createElement("span"); spine.className = "book-spine"; spine.setAttribute("aria-hidden", "true"); spine.textContent = book.title.trim().charAt(0).toLocaleUpperCase() || "B";
      const info = document.createElement("div"); info.className = "book-info";
      const title = document.createElement("strong"); title.textContent = book.title;
      const detail = document.createElement("span"); detail.textContent = [book.author, ...(book.genres || [])].filter(Boolean).join(" · ") || "Finished book";
      info.append(title, detail);
      const date = document.createElement("span"); date.className = "book-meta"; date.textContent = formatDate(book.finished);
      const actions = document.createElement("div"); actions.className = "book-actions";
      const edit = document.createElement("button"); edit.className = "icon-button"; edit.type = "button"; edit.dataset.edit = book.id;
      edit.setAttribute("aria-label", `Edit ${book.title}`); edit.title = "Edit book"; edit.textContent = "✎";
      const remove = document.createElement("button"); remove.className = "delete-book"; remove.type = "button"; remove.dataset.delete = book.id;
      remove.setAttribute("aria-label", `Remove ${book.title}`); remove.title = "Remove book"; remove.textContent = "×";
      actions.append(edit, remove);
      item.append(spine, info, date, actions); bookList.append(item);
    });
  }

  function formatDate(value) {
    return formatMonth(value.slice(0, 7));
  }

  function formatMonth(value) {
    const [year, month] = value.split("-").map(Number);
    return new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(new Date(year, month - 1, 1));
  }

  function thisMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }

  async function withExportState(task) {
    downloadCardsButton.disabled = true;
    shareCardsButton.disabled = true;
    exportMessage.textContent = "Preparing your cards…";
    try { await task(); }
    catch (error) { exportMessage.textContent = error.message || "Could not create the recap images."; }
    finally { downloadCardsButton.disabled = false; shareCardsButton.disabled = false; }
  }

  async function makeCardFiles() {
    if (document.fonts?.ready) await document.fonts.ready;
    const yearBooks = books.filter((book) => Number(book.finished.slice(0, 4)) === selectedYear)
      .sort((a, b) => b.finished.localeCompare(a.finished));
    const genres = tally(yearBooks.flatMap((book) => book.genres || []));
    const settings = tally(yearBooks.flatMap((book) => book.settings || []), settingKey);
    const overviewGroups = [];
    const addOverviewPages = (month, groupBooks) => {
      const pages = [];
      for (let index = 0; index < groupBooks.length; index += 12) pages.push(groupBooks.slice(index, index + 12));
      if (!pages.length) pages.push([]);
      pages.forEach((pageBooks, pageIndex) => overviewGroups.push({
        month, pageBooks, pageIndex, pageCount: pages.length, groupCount: groupBooks.length,
      }));
    };
    if (overviewMode.value === "month") {
      const months = new Map();
      yearBooks.forEach((book) => {
        const month = book.finished.slice(0, 7);
        if (!months.has(month)) months.set(month, []);
        months.get(month).push(book);
      });
      [...months.entries()].forEach(([month, monthBooks]) => addOverviewPages(month, monthBooks));
    } else addOverviewPages(null, yearBooks);
    if (!overviewGroups.length) addOverviewPages(null, []);
    const overviewSpecs = overviewGroups.map(({ month, pageBooks, pageIndex, pageCount, groupCount }) => ({
      key: month
        ? `month-${month.slice(5)}${pageCount > 1 ? `-${pageIndex + 1}` : ""}`
        : pageCount > 1 ? `overview-${pageIndex + 1}` : "overview",
      title: month ? `${formatMonth(month).toUpperCase()} · MONTHLY READING` : "MY READING YEAR",
      color: "#244737", text: "#f7f3e9", accent: "#d9e784",
      pageBooks, month, pageIndex, pageCount, groupCount,
    }));
    const specs = [
      ...overviewSpecs,
      { key: "genres", title: "THE GENRE MOOD", color: "#d9e784", text: "#24271f", accent: "#526040", rows: genres },
      { key: "settings", title: "PLACES IN STORIES", color: "#d6c4e8", text: "#24271f", accent: "#625876", rows: settings },
    ];
    return Promise.all(specs.map(async (spec) => {
      const canvas = drawCard(spec, yearBooks);
      const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Your browser couldn’t render a PNG.")), "image/png"));
      return new File([blob], `books-wrapped-${selectedYear}-${spec.key}.png`, { type: "image/png" });
    }));
  }

  async function sendCardsToTelegram(files) {
    let sent = 0;
    for (const [index, file] of files.entries()) {
      if (index) await new Promise((resolve) => window.setTimeout(resolve, 1_000));
      exportMessage.textContent = `Sending card ${index + 1} of ${files.length} to Telegram…`;
      const data = new FormData();
      data.append("document", file, file.name);
      try {
        const response = await fetch("/.netlify/functions/telegram-card", {
          method: "POST",
          headers: { Authorization: `tma ${telegramInitData}` },
          body: data,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not send a card to Telegram.");
        sent += 1;
      } catch (error) {
        if (sent) throw new Error(`Sent ${sent} of ${files.length} cards. ${error.message || "Please try again."}`);
        throw error;
      }
    }
  }

  function drawCard(spec, yearBooks) {
    const canvas = document.createElement("canvas");
    canvas.width = 1080; canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    const { width: w, height: h } = canvas;
    ctx.fillStyle = spec.color; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = .11; ctx.fillStyle = spec.accent;
    ctx.beginPath(); ctx.arc(920, 210, 270, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(60, 1120, 190, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = spec.text; ctx.font = "700 25px Arial"; ctx.fillText("BOOKS WRAPPED", 82, 100);
    ctx.textAlign = "right"; ctx.fillText(String(selectedYear), 998, 100); ctx.textAlign = "left";
    ctx.fillStyle = spec.accent; ctx.font = "700 21px Arial"; ctx.fillText(spec.title, 82, 236);
    ctx.fillStyle = spec.text;
    if (Array.isArray(spec.pageBooks)) {
      drawOverviewCard(ctx, spec, yearBooks);
    } else {
      const top = spec.rows[0];
      ctx.font = "600 88px Georgia";
      const headline = top?.label || (spec.key === "genres" ? "A story to come" : "Somewhere wonderful");
      drawWrapped(ctx, headline, 84, 435, 890, 104, 2);
      ctx.globalAlpha = .84; ctx.font = "30px Arial";
      ctx.fillText(top ? `${top.count} ${top.count === 1 ? (spec.key === "genres" ? "book" : "story") : (spec.key === "genres" ? "books" : "stories")}` : "Add details to your reading list", 88, 580);
      ctx.globalAlpha = 1;
      const rows = spec.rows.slice(0, 4);
      rows.forEach((row, index) => {
        const y = 790 + index * 95;
        ctx.globalAlpha = .2; ctx.fillStyle = spec.text; roundRect(ctx, 82, y - 57, 916, 72, 18); ctx.fill(); ctx.globalAlpha = 1;
        ctx.fillStyle = spec.text; ctx.font = "30px Arial"; ctx.fillText(clipText(ctx, row.label, 690), 112, y - 8);
        ctx.textAlign = "right"; ctx.font = "700 27px Arial"; ctx.fillText(String(row.count), 964, y - 8); ctx.textAlign = "left";
      });
      if (!rows.length) {
        ctx.globalAlpha = .2; ctx.fillStyle = spec.text; roundRect(ctx, 82, 705, 916, 120, 18); ctx.fill(); ctx.globalAlpha = 1;
        ctx.fillStyle = spec.text; ctx.font = "28px Arial"; ctx.fillText("Your next favorite is waiting.", 112, 777);
      }
    }
    ctx.globalAlpha = .65; ctx.fillStyle = spec.text; ctx.font = "700 18px Arial"; ctx.fillText("YOUR READING STORY", 84, 1260); ctx.globalAlpha = 1;
    ctx.fillStyle = spec.accent; ctx.font = "32px Arial"; ctx.fillText("✳", 965, 1264);
    return canvas;
  }

  function drawOverviewCard(ctx, spec, yearBooks) {
    ctx.fillStyle = spec.text;
    const titles = spec.pageBooks;
    const count = spec.groupCount ?? yearBooks.length;
    ctx.font = "600 62px Georgia";
    ctx.fillText(`${count} ${count === 1 ? "book" : "books"} finished`, 84, 430);
    ctx.globalAlpha = .84; ctx.font = "32px Arial";
    ctx.fillText(spec.month ? `Reading in ${formatMonth(spec.month)}.` : "A year between the covers.", 88, 500); ctx.globalAlpha = 1;
    ctx.fillStyle = spec.accent; ctx.font = "700 20px Arial";
    const shelfLabel = spec.pageCount > 1 ? `ON YOUR SHELF · PAGE ${spec.pageIndex + 1} OF ${spec.pageCount}` : "ON YOUR SHELF";
    ctx.fillText(shelfLabel, 88, 590);
    if (!titles.length) return;

    const columns = titles.length <= 1 ? 1 : titles.length <= 6 ? 2 : 3;
    const rows = Math.ceil(titles.length / columns);
    const gridX = 82; const gridTop = 620; const gridWidth = 916; const gridBottom = 1218;
    const columnGap = 14; const rowGap = 14;
    const cellWidth = (gridWidth - columnGap * (columns - 1)) / columns;
    const cellHeight = (gridBottom - gridTop - rowGap * (rows - 1)) / rows;
    const firstNumber = spec.pageIndex * 12;
    titles.forEach((book, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const x = gridX + column * (cellWidth + columnGap);
      const y = gridTop + row * (cellHeight + rowGap);
      ctx.globalAlpha = .1; ctx.fillStyle = spec.text;
      roundRect(ctx, x, y, cellWidth, cellHeight, 14); ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = spec.accent; ctx.font = "700 15px Arial";
      ctx.fillText(String(firstNumber + index + 1).padStart(2, "0"), x + 14, y + 25);
      const titleX = x + 14; const titleY = y + 52; const titleWidth = cellWidth - 28;
      const titleHeight = cellHeight - 62;
      let titleSize = Math.min(32, Math.max(18, Math.round(Math.min(titleWidth, titleHeight) * .12)));
      ctx.font = `${titleSize}px Georgia`;
      let lines = wrapLines(ctx, book.title, titleWidth);
      while (lines.length * titleSize * 1.08 > titleHeight && titleSize > 10) {
        titleSize -= 1;
        ctx.font = `${titleSize}px Georgia`;
        lines = wrapLines(ctx, book.title, titleWidth);
      }
      ctx.fillStyle = spec.text;
      drawWrapped(ctx, book.title, titleX, titleY, titleWidth, titleSize * 1.08, lines.length);
    });
  }

  function drawWrapped(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    wrapLines(ctx, text, maxWidth).slice(0, maxLines)
      .forEach((value, index) => ctx.fillText(clipText(ctx, value, maxWidth), x, y + index * lineHeight));
  }

  function wrapLines(ctx, text, maxWidth) {
    const words = String(text).split(/\s+/); let line = ""; const lines = [];
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  function clipText(ctx, text, maxWidth) {
    let value = String(text);
    while (value.length && ctx.measureText(value).width > maxWidth) value = `${value.slice(0, -2).trimEnd()}…`;
    return value;
  }

  function roundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath(); ctx.roundRect(x, y, width, height, radius);
  }

  function downloadFiles(files) {
    files.forEach((file, index) => {
      window.setTimeout(() => {
        const url = URL.createObjectURL(file);
        const link = document.createElement("a"); link.href = url; link.download = file.name;
        document.body.append(link); link.click(); link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      }, index * 250);
    });
  }
})();
