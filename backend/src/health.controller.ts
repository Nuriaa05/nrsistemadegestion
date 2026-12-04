import { Controller, Get } from "@nestjs/common";

import { PrismaService } from "./prisma/prisma.service";
import { AllowOnlineGuest } from "./modules/online-access/online-access.guard";

type HealthResponse = {
  status: "ok";
  service: "nr-sistema-de-gestion-backend";
  timestamp: string;
};

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @AllowOnlineGuest("health")
  getHealth(): HealthResponse {
    return {
      status: "ok",
      service: "nr-sistema-de-gestion-backend",
      timestamp: new Date().toISOString(),
    };
  }

  @Get("ready")
  async getReadiness() {
    const [, products, combos, sales, purchases] = await Promise.all([
      this.prisma.$queryRawUnsafe("SELECT 1 AS ok"),
      this.prisma.product.count(),
      this.prisma.combo.count(),
      this.prisma.sale.count(),
      this.prisma.purchase.count(),
    ]);

    return {
      status: "ready" as const,
      service: "nr-sistema-de-gestion-backend" as const,
      counts: { products, combos, sales, purchases },
    };
  }
}
