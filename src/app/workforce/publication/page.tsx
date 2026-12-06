import {ReportingQueueStatus} from "@/components/buildpulse/ReportingQueueStatus";
import Link from "next/link";
import {redirect} from "next/navigation";
import {requireBuildPulseWorkforce} from "@/lib/buildpulse/workforce-auth";
import {EditorialPublicationPanel} from "@/components/buildpulse/EditorialPublicationPanel";
export const dynamic="force-dynamic";
export const metadata={title:"Editorial publication | BuildPulse",robots:{index:false,follow:false}};
export default async function Publication(){
 const auth=await requireBuildPulseWorkforce(["founder","admin","editorial"]);
 if(!auth.ok)redirect(auth.reason==="mfa_required"?"/auth/mfa?next=/workforce/publication":"/auth?next=/workforce/publication");
 return <main className="mx-auto max-w-[1440px] px-5 py-12">
 <Link href="/workforce" className="text-sm font-bold underline">Workforce console</Link>
 <h1 className="mt-5 text-4xl font-black">Editorial publication</h1>
 <p className="mt-3 max-w-3xl leading-7">Review complete original articles, source evidence and individual translation revisions. Publishing a reviewed article can enqueue all supported languages when the versioned translation queue is enabled. Approval never implies that an underlying source is licensed for full-text copying.</p>
 <ReportingQueueStatus/>
 <div className="mt-8 grid gap-6 lg:grid-cols-2"><EditorialPublicationPanel kind="article"/><EditorialPublicationPanel kind="translation"/></div>
 </main>;
}
