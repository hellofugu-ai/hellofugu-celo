import { Nav } from "@/components/Nav";
import { Hero } from "@/components/hero/Hero";
import { Safety, SeeInside } from "@/components/Sections";
import { Footer } from "@/components/Footer";
import { Cta } from "@/components/Cta";
import { Demo } from "@/components/Demo";
import { ApprovalsScroll } from "@/components/ApprovalsScroll";
import { MeetMinds } from "@/components/MindCards";
import { PoweredBy } from "@/components/PoweredBy";
import { PayAsYouGo } from "@/components/PayAsYouGo";

export default function Home() {
  return (
    <>
      <Nav />
      <main id="top">
        <Hero />
        <PoweredBy />
        <MeetMinds />
        <ApprovalsScroll />
        <div className="lg:hidden">
          <Safety />
        </div>
        <SeeInside />
        <Demo />
        <PayAsYouGo />
        <Cta />
      </main>
      <Footer />
    </>
  );
}
