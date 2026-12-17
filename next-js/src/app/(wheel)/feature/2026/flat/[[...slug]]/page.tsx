import { query2026 } from "@/app/(wheel)/_wheel/query2026";
import { wheelPage } from "@/app/(wheel)/_wheel/wheelPage";

// The 2026 list on the first, flat version of the wheel. Not linked from anywhere.
const { Page, generateMetadata } = wheelPage({
  year: 2026,
  base: "/feature/2026/flat",
  query: query2026,
  look: "flat",
  hidden: true,
});

export { generateMetadata };
export default Page;
