// The package entry runs a self-test when bundled, so the library file is imported directly.
declare module "pdf-parse/lib/pdf-parse.js" {
  import pdfParse from "pdf-parse";
  export default pdfParse;
}
