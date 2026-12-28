export interface PitchActionState {
  ok?: boolean;
  error?: string;
  pitch?: {
    outreachId: string;
    subject: string;
    message: string;
    pitchType: string;
    tone: string;
    channel: string;
    serviceCategory: string;
    model: string | null;
    trimmed: boolean;
  };
}

export interface SimpleActionState {
  ok?: boolean;
  message?: string;
  error?: string;
}
