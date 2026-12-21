import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getGuideBySlug, SEO_GUIDES } from "@/lib/guides";
import { buildPublicMetadata } from "@/lib/seo";
import { buildGuidePageSchema } from "@/lib/schema";
import { JsonLd } from "@/components/seo/JsonLd";
import { GuidePageView } from "@/components/seo/GuidePageView";

export const dynamicParams = false;
export const revalidate = 3600;

export function generateStaticParams() {
  return SEO_GUIDES.map((guide) => ({ slug: guide.slug }));
}

interface GuidePageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) return {};

  return buildPublicMetadata({
    title: guide.title,
    description: guide.description,
    path: guide.path,
  });
}

export default async function GuideDetailPage({ params }: GuidePageProps) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) {
    notFound();
  }

  const schema = buildGuidePageSchema(guide);

  return (
    <>
      <JsonLd id={`schema-guide-${guide.slug}`} data={schema} />
      <GuidePageView guide={guide} />
    </>
  );
}
