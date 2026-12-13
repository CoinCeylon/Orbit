const dateFormat = new Intl.DateTimeFormat("en-LK", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Colombo",
});

export function formatDate(date: Date) {
  return dateFormat.format(new Date(date));
}
