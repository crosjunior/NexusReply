export type CalendarProvider = "google" | "outlook";

export interface CalendarConnection {
  id: string;
  workspace_id: string;
  user_id?: string | null;
  provider: CalendarProvider;
  account_email: string;
  calendar_id: string | null;
  status: "active" | "disconnected";
  settings: {
    duration_minutes: number;
    create_meeting_link: boolean;
    default_meeting_url?: string;
    business_hours: {
      start: string; // "09:00"
      end: string; // "18:00"
      days?: number[];
    };
  };
  created_at: string;
  updated_at: string;
}

export interface Appointment {
  id: string;
  workspace_id: string;
  calendar_connection_id: string | null;
  contact_id: string | null;
  deal_id?: string | null;
  user_id?: string | null;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string;
  meeting_type?: string | null;
  meeting_url: string | null;
  provider_event_id: string | null;
  status: "scheduled" | "cancelled" | "rescheduled";
  reminder_24h_sent_at?: string | null;
  reminder_1h_sent_at?: string | null;
  attendance_status?: string | null;
  created_at: string;
}

export interface AppointmentTypeRow {
  id: string;
  workspace_id: string;
  name: string;
  duration_minutes: number;
  buffer_minutes: number;
  min_notice_hours: number;
  business_hours: { start: string; end: string; days?: number[] };
  mode: "online" | "presencial";
  is_active: boolean;
}

export interface AvailableSlot {
  start: string;
  end: string;
  label: string; // "Segunda, 10/11 às 14:00"
}
