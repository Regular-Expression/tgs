import { query2026 } from "@/app/(wheel)/_wheel/query2026";
import { wheelPage } from "@/app/(wheel)/_wheel/wheelPage";

const { Page, generateMetadata } = wheelPage({
  year: 2026,
  base: "/feature/2026",
  query: query2026,
});

export { generateMetadata };
export default Page;
