const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function ordinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  switch (day % 10) {
    case 1: return "st";
    case 2: return "nd";
    case 3: return "rd";
    default: return "th";
  }
}

export function formatDate(unixSeconds: number, format: string, timezoneOffsetSeconds: number): string {
  const date = new Date((unixSeconds + timezoneOffsetSeconds) * 1000);
  const year = date.getUTCFullYear();
  const monthIndex = date.getUTCMonth();
  const day = date.getUTCDate();
  const hours24 = date.getUTCHours();
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();
  let output = "";
  for (let i = 0; i < format.length; i += 1) {
    const character = format[i]!;
    if (character === "\\") {
      i += 1;
      if (i < format.length) output += format[i];
      continue;
    }
    switch (character) {
      case "Y": output += String(year); break;
      case "y": output += pad2(year % 100); break;
      case "F": output += MONTHS_FULL[monthIndex]; break;
      case "M": output += MONTHS_SHORT[monthIndex]; break;
      case "m": output += pad2(monthIndex + 1); break;
      case "n": output += String(monthIndex + 1); break;
      case "d": output += pad2(day); break;
      case "j": output += String(day); break;
      case "S": output += ordinal(day); break;
      case "H": output += pad2(hours24); break;
      case "G": output += String(hours24); break;
      case "h": output += pad2(hours12); break;
      case "g": output += String(hours12); break;
      case "i": output += pad2(minutes); break;
      case "s": output += pad2(seconds); break;
      case "a": output += hours24 < 12 ? "am" : "pm"; break;
      case "A": output += hours24 < 12 ? "AM" : "PM"; break;
      default: output += character;
    }
  }
  return output;
}

export function isoDate(unixSeconds: number, timezoneOffsetSeconds: number): string {
  return new Date((unixSeconds + timezoneOffsetSeconds) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export interface UrlSet {
  origin: string;
  site: string;
  admin: string;
  login: string;
  logout: string;
  feed: string;
  feedFor(kind: string, ref?: string): string;
  commentsFeed: string;
  post(cid: number): string;
  page(slug: string): string;
  category(slug: string, page?: number): string;
  tag(slug: string, page?: number): string;
  author(uid: number, page?: number): string;
  search(keywords: string, page?: number): string;
  date(year: number, month?: number, day?: number, page?: number): string;
  attachment(cid: number): string;
  comment(cid: number, type: "comment" | "trackback"): string;
  commentPage(permalink: string, page: number): string;
  archive(year: number, month: number, page?: number): string;
  pageN(pageNumber: number): string;
  token(path: string, token: string): string;
  upload(key: string): string;
}

export function createUrls(origin: string, mediaOrigin?: string): UrlSet {
  const base = origin.replace(/\/+$/, "");
  const admin = `${base}/admin/`;
  const dateUrl = (year: number, month?: number, day?: number, page?: number): string => {
    const y = String(year).padStart(4, "0");
    const m = typeof month === "number" ? pad2(month) : "";
    const d = typeof day === "number" ? pad2(day) : "";
    const path = m ? `/${y}/${m}${d ? `/${d}` : ""}` : `/${y}`;
    return page && page > 1 ? `${base}${path}/page/${page}/` : `${base}${path}/`;
  };
  return {
    origin: base,
    site: `${base}/`,
    admin,
    login: `${admin}login.php`,
    logout: `${admin}logout.php`,
    feed: `${base}/feed/`,
    feedFor: (kind, ref) => {
      const suffix = kind === "comments" ? "/comments" : kind === "category" ? `/category/${encodeURIComponent(ref ?? "")}` : kind === "tag" ? `/tag/${encodeURIComponent(ref ?? "")}` : kind === "author" ? `/author/${encodeURIComponent(ref ?? "")}` : kind === "search" ? `/search/${encodeURIComponent(ref ?? "")}` : "";
      return `${base}${suffix}/feed/`;
    },
    commentsFeed: `${base}/feed/comments/`,
    post: (cid) => `${base}/archives/${cid}/`,
    page: (slug) => `${base}/${encodeURIComponent(slug)}.html`,
    category: (slug, pg) => pg && pg > 1 ? `${base}/category/${encodeURIComponent(slug)}/${pg}/` : `${base}/category/${encodeURIComponent(slug)}/`,
    tag: (slug, pg) => pg && pg > 1 ? `${base}/tag/${encodeURIComponent(slug)}/${pg}/` : `${base}/tag/${encodeURIComponent(slug)}/`,
    author: (uid, pg) => pg && pg > 1 ? `${base}/author/${uid}/${pg}/` : `${base}/author/${uid}/`,
    search: (keywords, pg) => {
      const part = `/search/${encodeURIComponent(keywords)}/`;
      return pg && pg > 1 ? `${base}${part}${pg}/` : `${base}${part}`;
    },
    date: dateUrl,
    attachment: (cid) => `${base}/attachment/${cid}/`,
    comment: (cid, type) => `${base}/archives/${cid}/comment-page-1#${type}-${cid}`,
    commentPage: (permalink, pg) => `${permalink.replace(/\/$/, "")}/comment-page-${pg}`,
    archive: (year, month, pg) => dateUrl(year, month, undefined, pg),
    pageN: (pageNumber) => (pageNumber <= 1 ? `${base}/` : `${base}/page/${pageNumber}/`),
    token: (path, token) => {
      const resolved = new URL(path, base);
      resolved.searchParams.set("_", token);
      return resolved.pathname + resolved.search;
    },
   upload: (key) => `${(mediaOrigin ?? base).replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`,
  };
}
