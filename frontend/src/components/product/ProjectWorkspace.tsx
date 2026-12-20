import { PersonalDrive } from "@/components/projects/PersonalDrive";

export interface ProjectWorkspaceProps {
  projectId: string;
}

export function ProjectWorkspace({ projectId }: ProjectWorkspaceProps) {
  return <PersonalDrive key={projectId} folder={projectId} />;
}
