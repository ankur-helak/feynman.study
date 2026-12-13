export function signedInLearning() {
  return process.env.NODE_ENV === "production" || process.env.PERSISTENCE_BACKEND === "supabase";
}
