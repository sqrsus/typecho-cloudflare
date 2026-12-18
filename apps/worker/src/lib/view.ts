const MONTHS_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function ordinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

/**
 * Small PHP-date()-compatible formatter for the date tokens used by Typecho
 * themes and options. Timezone is the offset stored in the `timezone` option.
 */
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
      case "Y":
        output += String(year);
        break;
      case "y":
        output += pad2(year % 100);
        break;
      case "F":
        output += MONTHS_FULL[monthIndex];
        break;
      case "M":
        output += MONTHS_SHORT[monthIndex];
        break;
      case "m":
        output += pad2(monthIndex + 1);
        break;
      case "n":
        output += String(monthIndex + 1);
        break;
      case "d":
        output += pad2(day);
        break;
      case "j":
        output += String(day);
        break;
      case "S":
        output += ordinal(day);
        break;
      case "H":
        output += pad2(hours24);
        break;
      case "G":
        output += String(hours24);
        break;
      case "h":
        output += pad2(hours12);
        break;
      case "g":
        output += String(hours12);
        break;
      case "i":
        output += pad2(minutes);
        break;
      case "s":
        output += pad2(seconds);
        break;
      case "a":
        output += hours24 < 12 ? "am" : "pm";
        break;
      case "A":
        output += hours24 < 12 ? "AM" : "PM";
        break;
      default:
        output += character;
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
  commentsFeed: string;
  post(cid: number): string;
  page(slug: string): string;
  category(slug: string, page?: number): string;
  archive(year: number, month: number, page?: number): string;
  pageN(pageNumber: number): string;
  upload(key: string): string;
}

export function createUrls(origin: string, mediaOrigin?: string): UrlSet {
  const base = origin.replace(/\/+$/, "");
  const admin = `${base}/admin/`;
  return {
    origin: base,
    site: `${base}/`,
    admin,
    login: `${admin}login.php`,
    logout: `${admin}logout.php`,
    feed: `${base}/feed/`,
    commentsFeed: `${base}/feed/comments/`,
    post: (cid) => `${base}/archives/${cid}/`,
    page: (slug) => `${base}/${encodeURIComponent(slug)}.html`,
    category: (slug, page) =>
      page && page > 1
        ? `${base}/category/${encodeURIComponent(slug)}/${page}/`
        : `${base}/category/${encodeURIComponent(slug)}/`,
    archive: (year, month, page) => {
      const yearString = String(year).padStart(4, "0");
      const monthString = pad2(month);
      return page && page > 1
        ? `${base}/${yearString}/${monthString}/page/${page}/`
        : `${base}/${yearString}/${monthString}/`;
    },
    pageN: (pageNumber) => (pageNumber <= 1 ? `${base}/` : `${base}/page/${pageNumber}/`),
    upload: (key) => `${(mediaOrigin ?? base).replace(/\/+$/, "")}/${key.replace(/^\/+/, "")}`,
  };
}
