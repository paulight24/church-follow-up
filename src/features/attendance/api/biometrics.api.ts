import type { AxiosResponse } from 'axios';
import api from '@/config/api';

export interface DescriptorRow {
  memberId: string;
  enrollmentId: string;
  descriptor: number[];
  memberName: string;
}

export interface EnrollmentStatus {
  memberId: string;
  enrolled: boolean;
  enrolledAt?: string;
  enrollmentStatus?: string;
  enrollmentId?: string;
}

export interface EnrollRequest {
  memberId: string;
  descriptor: number[];
  quality?: number;
  enrollmentMethod?: 'SELF' | 'ADMIN';
  consentAcknowledged: true;
}

export const biometricsApi = {
  /** Fetch all enrolled descriptors for the church. Keep in memory only. */
  getDescriptors(): Promise<AxiosResponse<{ data: DescriptorRow[] }>> {
    return api.get('/biometrics/descriptors');
  },

  getStatus(memberId: string): Promise<AxiosResponse<{ data: EnrollmentStatus }>> {
    return api.get(`/biometrics/status/${memberId}`);
  },

  enroll(body: EnrollRequest): Promise<AxiosResponse<{ data: { enrollmentId: string } }>> {
    return api.post('/biometrics/enroll', body);
  },

  revoke(memberId: string): Promise<AxiosResponse<unknown>> {
    return api.delete(`/biometrics/enroll/${memberId}`);
  },

  logEvent(body: {
    serviceId?: string;
    eventStatus: string;
    confidence?: number;
    enrollmentId?: string;
    memberId?: string;
  }): Promise<AxiosResponse<unknown>> {
    return api.post('/biometrics/events', body);
  },
};
