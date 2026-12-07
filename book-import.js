const countryAliases = makeCountryAliases();

export function parseBookLine(rawLine) {
  const line = String(rawLine).trim()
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
    const body = separatedTitle[2].replace(/\s*\([^()]*\)(?=\s*(?:[-–—,;]|$))/g, "");
    const dashParts = body.split(/\s+[-–—]\s+/);
    if (dashParts.length > 1) {
      const titleParts = dashParts.shift().split(/\s*[,;]\s*/);
      const metadata = [...titleParts.slice(1), ...dashParts].join(",");
      return makeParsedBook(separatedTitle[1], titleParts[0], metadata);
    }
    const parts = body.split(/\s*[,;]\s*/);
    return makeParsedBook(separatedTitle[1], parts[0], parts.slice(1).join(","));
  }
  return null;
}

function makeParsedBook(author, title, metadata) {
  const cleanedMetadata = metadata.replace(/\s*\([^()]*\)/g, "");
  const details = cleanedMetadata.replace(/^[,;\s-–—]+|[,;\s-–—]+$/g, "")
    .split(/\s*[,;]\s*|\s+[-–—]\s+/).map((part) => part.trim()).filter(Boolean);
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

export function isCountryName(value) {
  return countryAliases.has(normalizeSetting(value));
}

export function normalizeSetting(value) {
  return String(value).normalize("NFKC").trim().toLocaleLowerCase().replace(/ё/g, "е");
}

export function settingKey(label) {
  return countryAliases.get(normalizeSetting(label)) || normalizeSetting(label);
}

export function sameBook(first, second) {
  const firstTitle = normalizeBookText(first.title);
  if (!firstTitle || firstTitle !== normalizeBookText(second.title)) return false;
  const firstAuthor = normalizeBookText(first.author);
  const secondAuthor = normalizeBookText(second.author);
  return !firstAuthor || !secondAuthor || firstAuthor === secondAuthor;
}

function normalizeBookText(value) {
  return String(value || "").normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/ё/g, "е")
    .replace(/^\s*\d+\s*[.)]\s*/, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function makeCountryAliases() {
  const codes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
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
