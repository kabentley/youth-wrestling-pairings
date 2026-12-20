import { db } from "@/lib/db";

// A grant applies to one meet, while its recipient is a coach on the home team.
export async function getMeetCoordinatorAccess(meetId: string, userId: string) {
  const meet = await db.meet.findUnique({
    where: { id: meetId },
    select: {
      deletedAt: true, homeTeamId: true,
      homeTeam: { select: { headCoachId: true } },
      meetTeams: { select: { teamId: true } },
      coordinatorAccesses: { where: { userId }, include: { user: { select: { role: true, teamId: true } } } },
    },
  });
  const grant = meet?.coordinatorAccesses[0];
  const isOriginalCoordinator = Boolean(meet && !meet.deletedAt && meet.homeTeam?.headCoachId === userId);
  const isParticipatingCoach = Boolean(grant?.user.role === "COACH" && meet?.meetTeams.some(team => team.teamId === grant.user.teamId));
  const isDelegatedCoordinator = Boolean(meet && !meet.deletedAt && grant && !grant.revokedAt &&
    isParticipatingCoach && grant.user.teamId === meet.homeTeamId);
  const delegationEnded = Boolean(grant && !isDelegatedCoordinator && !isOriginalCoordinator && grant.user.role !== "ADMIN");
  return { isOriginalCoordinator, isDelegatedCoordinator, isCoordinator: isOriginalCoordinator || isDelegatedCoordinator,
    delegationEnded, isParticipatingCoach, hasAssignedCoordinator: Boolean(meet?.homeTeam?.headCoachId) };
}
