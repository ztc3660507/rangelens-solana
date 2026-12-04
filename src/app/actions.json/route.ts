import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    rules: [
      {
        pathPattern: "/api/actions/audit*",
        apiPath: "/api/actions/audit*",
      },
      {
        pathPattern: "/audit/*",
        apiPath: "/api/actions/audit?pool=*",
      },
    ],
  });
}
