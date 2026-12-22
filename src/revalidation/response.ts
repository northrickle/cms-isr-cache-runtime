export function respondToRevalidation(
  source: "cache" | "webhook",
  status: number,
  result: string,
): Response {
  const details = { status, result };
  if (status < 400) {
    console.info(`[Storyblok ${source}] success`, details);
  } else {
    console.error(`[Storyblok ${source}] failed`, details);
  }

  return Response.json({ result }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
