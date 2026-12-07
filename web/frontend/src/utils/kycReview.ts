import axios from 'axios';

export function isKycReviewUnavailable(error: unknown): boolean {
  return axios.isAxiosError(error) && (
    error.response?.status === 404 || error.response?.data?.code === 'KYC_ALREADY_REVIEWED'
  );
}
