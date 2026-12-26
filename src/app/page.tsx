import { loadLocalCatalog } from "@/lib/data-loader";
import SimulatorApp from "@/components/simulator/SimulatorApp";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const catalog = loadLocalCatalog();
  return <SimulatorApp initialCatalog={catalog} />;
}
