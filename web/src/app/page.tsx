import { preload } from "react-dom";
import { Landing } from "@/components/landing/Landing";

export default function Page() {
  // The hero objects mount only after the stage is measured; fetch the painted ones ahead of their drop.
  for (const name of ["chai", "auto", "shoe"]) preload(`/art/${name}.webp`, { as: "image" });
  return <Landing />;
}
