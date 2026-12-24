const path = require("node:path");

const MIME_TYPES = new Map([
  [".avif", "image/avif"],
  [".apng", "image/apng"],
  [".bmp", "image/bmp"],
  [".gif", "image/gif"],
  [".heic", "image/heic"],
  [".heif", "image/heif"],
  [".ico", "image/vnd.microsoft.icon"],
  [".jfif", "image/jpeg"],
  [".jpe", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".jxl", "image/jxl"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".tif", "image/tiff"],
  [".tiff", "image/tiff"],
  [".webp", "image/webp"]
]);

function sniffImageType(data) {
  if (!data || data.length < 4) return null;

  if (data.length >= 8 && data.subarray(0, 8).equals(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  )) return "image/png";
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.subarray(0, 3).toString("ascii") === "GIF") return "image/gif";
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString("ascii") === "RIFF" &&
    data.subarray(8, 12).toString("ascii") === "WEBP"
  ) return "image/webp";
  if (data.subarray(0, 2).toString("ascii") === "BM") return "image/bmp";
  if (
    data.length >= 4 &&
    (data.subarray(0, 4).toString("ascii") === "II*\0" ||
     data.subarray(0, 4).toString("ascii") === "MM\0*")
  ) return "image/tiff";
  if (data.length >= 12 && data.readUInt32BE(0) === 12 &&
      data.subarray(4, 8).toString("ascii") === "JXL ") return "image/jxl";
  if (data[0] === 0xff && data[1] === 0x0a) return "image/jxl";
  if (data.length >= 12 && data.subarray(4, 8).toString("ascii") === "ftyp") {
    const brands = data.subarray(8, 32).toString("ascii");
    if (/\b(?:avif|avis)\b/.test(brands)) return "image/avif";
    if (/\b(?:heic|heix|hevc|hevx|heim|heis|mif1|msf1)\b/.test(brands)) {
      return "image/heic";
    }
  }

  const text = data.subarray(0, 1024).toString("utf8").replace(/^\uFEFF/, "").trimStart();
  if (/^(?:<\?xml[\s\S]*?\?>\s*)?<svg(?:\s|>)/i.test(text)) return "image/svg+xml";
  return null;
}

function imageMimeType(value, contentType = "", data) {
  const suppliedType = contentType.split(";")[0].trim().toLowerCase();
  if (suppliedType.startsWith("image/")) return suppliedType;

  let extension;
  try {
    extension = path.extname(new URL(value).pathname).toLowerCase();
  } catch {
    extension = path.extname(value.split(/[?#]/, 1)[0]).toLowerCase();
  }
  return MIME_TYPES.get(extension) || sniffImageType(data);
}

module.exports = { imageMimeType };
