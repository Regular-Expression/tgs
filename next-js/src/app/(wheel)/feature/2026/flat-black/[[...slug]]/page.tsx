import { query2026 } from "@/app/(wheel)/_wheel/query2026";
import { wheelPage } from "@/app/(wheel)/_wheel/wheelPage";

// The 2026 list on a flat wheel in black. Not linked from anywhere.
const { Page, generateMetadata } = wheelPage({
  year: 2026,
  base: "/feature/2026/flat-black",
  query: query2026,
  look: "flat-black",
  hidden: true,
});

export { generateMetadata };
export default Page;
