import type { QueryClient } from "@tanstack/react-query";

export const studentQueryKeys = {
  all: ["student"] as const,
  profile: () => [...studentQueryKeys.all, "profile"] as const,
  subjects: () => [...studentQueryKeys.all, "subjects"] as const,
};

export async function invalidateStudentDashboard(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: studentQueryKeys.profile() }),
    queryClient.invalidateQueries({ queryKey: studentQueryKeys.subjects() }),
  ]);
}
