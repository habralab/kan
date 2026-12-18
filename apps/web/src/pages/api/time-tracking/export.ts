import type { NextApiRequest, NextApiResponse } from "next";

import { withRateLimit } from "@kan/server/utils/rateLimit";

import { proxyToApi } from "~/utils/api-proxy";

export const config = { api: { bodyParser: false, responseLimit: false } };

export default withRateLimit(
  { keyPrefix: "time-tracking-export", points: 20, duration: 60 },
  (req: NextApiRequest, res: NextApiResponse) => {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed" });
    }
    const query = new URL(req.url ?? "", "http://localhost").search;
    return proxyToApi(req, res, `/v1/time-tracking/export${query}`, {
      streamCsv: true,
    });
  },
);
