// Envoi de fichiers sur IPFS via l'API v3 de Pinata
require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");

const UPLOAD_URL = "https://uploads.pinata.cloud/v3/files";

const MIME_TYPES = {
  ".pdf": "application/pdf",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

async function uploadBlob(blob, fileName) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) {
    throw new Error("PINATA_JWT manquant dans le .env");
  }

  const form = new FormData();
  form.append("file", blob, fileName);
  form.append("name", fileName);
  form.append("network", "public");

  const response = await fetch(UPLOAD_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  });

  if (!response.ok) {
    throw new Error(`Pinata a refusé ${fileName} (${response.status}) : ${await response.text()}`);
  }

  const { data } = await response.json();
  return data.cid;
}

async function uploadFile(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  const type = MIME_TYPES[extension] || "application/octet-stream";
  const blob = new Blob([fs.readFileSync(filePath)], { type });
  return uploadBlob(blob, path.basename(filePath));
}

async function uploadJson(content, fileName) {
  const blob = new Blob([JSON.stringify(content, null, 2)], { type: "application/json" });
  return uploadBlob(blob, fileName);
}

module.exports = { uploadFile, uploadJson };
