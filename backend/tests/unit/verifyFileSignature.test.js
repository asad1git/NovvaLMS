const fs = require("fs");
const os = require("os");
const path = require("path");
const JSZip = require("jszip");
const { verifyFileSignature } = require("../../utils/verifyFileSignature");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "novva-sig-"));
const write = (name, data) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, data);
  return p;
};

async function zipWith(files) {
  const z = new JSZip();
  for (const [name, content] of Object.entries(files)) z.file(name, content);
  return z.generateAsync({ type: "nodebuffer" });
}

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("verifyFileSignature (upload magic-byte validation)", () => {
  test("accepts a real PDF header", async () => {
    expect(await verifyFileSignature(write("ok.pdf", "%PDF-1.7\n..."), "pdf")).toBeNull();
  });

  test("rejects plain text renamed to .pdf", async () => {
    expect(await verifyFileSignature(write("fake.pdf", "hello world"), "pdf")).toMatch(/PDF/);
  });

  test("accepts PNG and JPEG signatures, rejects mismatches", async () => {
    const png = write("ok.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    const jpg = write("ok.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]));
    expect(await verifyFileSignature(png, "png")).toBeNull();
    expect(await verifyFileSignature(jpg, "jpg")).toBeNull();
    expect(await verifyFileSignature(png, "jpg")).toMatch(/JPEG/);
    expect(await verifyFileSignature(jpg, "png")).toMatch(/PNG/);
  });

  test("accepts genuine text, rejects binary renamed to .txt (null byte)", async () => {
    expect(await verifyFileSignature(write("ok.txt", "plain notes\nline 2"), "txt")).toBeNull();
    expect(await verifyFileSignature(write("bin.txt", Buffer.from([0x41, 0x00, 0x42, 0x43])), "txt")).toMatch(/binary/);
  });

  test("accepts a real DOCX structure", async () => {
    const docx = write("ok.docx", await zipWith({ "word/document.xml": "<w:document/>" }));
    expect(await verifyFileSignature(docx, "docx")).toBeNull();
  });

  test("rejects a real DOCX renamed to .pptx (checks OOXML internals, not just 'is a zip')", async () => {
    const docx = write("renamed.pptx", await zipWith({ "word/document.xml": "<w:document/>" }));
    expect(await verifyFileSignature(docx, "pptx")).toMatch(/PowerPoint/);
  });

  test("accepts a real PPTX structure", async () => {
    const pptx = write("ok.pptx", await zipWith({ "ppt/slides/slide1.xml": "<p:sld/>" }));
    expect(await verifyFileSignature(pptx, "pptx")).toBeNull();
  });

  test("accepts any valid ZIP for code/archive submissions", async () => {
    const zip = write("code.zip", await zipWith({ "main.py": "print(1)" }));
    expect(await verifyFileSignature(zip, "zip")).toBeNull();
  });

  test("rejects a non-zip renamed to .docx", async () => {
    expect(await verifyFileSignature(write("fake.docx", "not a zip"), "docx")).toMatch(/DOCX/);
  });
});
