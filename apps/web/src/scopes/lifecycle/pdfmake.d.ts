// pdfmake ships no types. These are the calls that render.ts makes, of the browser build, which also
// runs in Node.
declare module "pdfmake/build/pdfmake.js" {
  interface Pdf {
    getBlob(): Promise<Blob>;
    getBuffer(): Promise<Uint8Array>;
  }
  type FontFiles = Record<"normal" | "bold" | "italics" | "bolditalics", string>;
  const pdfMake: {
    addVirtualFileSystem(files: Record<string, { data: Uint8Array }>): void;
    setFonts(families: Record<string, FontFiles>): void;
    createPdf(definition: object): Pdf;
  };
  export default pdfMake;
}
