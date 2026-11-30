type Part = {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; attachmentId?: string };
  parts?: Part[];
};

function htmlText(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content;
  root
    .querySelectorAll("script,style,title,iframe,noscript,[hidden]")
    .forEach((node) => node.remove());
  root.querySelectorAll("a[href]").forEach((link) => {
    const url = link.getAttribute("href") || "";
    if (/^https?:\/\//i.test(url) && url !== link.textContent?.trim())
      link.append(" (" + url + ")");
  });
  root.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  root
    .querySelectorAll("p,div,li,tr,h1,h2,h3,blockquote")
    .forEach((node) => node.append("\n"));
  return (root.textContent || "").replace(/\n(?:[ \t]*\n){2,}/g, "\n\n").trim();
}

export async function bodyText(
  part: Part,
  loadPart: (id: string) => Promise<string>,
): Promise<string> {
  if (
    part.filename ||
    part.headers?.some(
      (h) =>
        h.name.toLowerCase() === "content-disposition" &&
        /^attachment\b/i.test(h.value),
    )
  )
    return "";
  if (part.parts?.length) {
    if (part.mimeType === "multipart/alternative") {
      const preferred = [...part.parts].sort(
        (a, b) =>
          Number(b.mimeType === "text/plain") -
          Number(a.mimeType === "text/plain"),
      );
      for (const child of preferred) {
        const text = await bodyText(child, loadPart);
        if (text.trim()) return text;
      }
      return "";
    }
    const parts = await Promise.all(
      part.parts.map((p) => bodyText(p, loadPart)),
    );
    return parts.filter(Boolean).join("\n\n");
  }
  if (part.mimeType !== "text/plain" && part.mimeType !== "text/html")
    return "";
  const data =
    part.body?.data ||
    (part.body?.attachmentId && (await loadPart(part.body.attachmentId)));
  if (!data) return "";
  const bytes = Uint8Array.from(
    atob(data.replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0),
  );
  const contentType = part.headers?.find(
    (h) => h.name.toLowerCase() === "content-type",
  )?.value;
  const charset = contentType?.match(/charset\s*=\s*["']?([^\s;"']+)/i)?.[1];
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    decoder = new TextDecoder();
  }
  const text = decoder.decode(bytes);
  return part.mimeType === "text/html" ? htmlText(text) : text.trim();
}
