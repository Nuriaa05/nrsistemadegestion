import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { OnlineConfig } from "../../config/online.config";
import { PrismaService } from "../../prisma/prisma.service";

@Injectable()
export class DataExportAuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async record(section: string, rowCount: number): Promise<void> {
    const actor = this.config.get<OnlineConfig>("online")?.username ?? "Uso local";
    await this.prisma.dataExportAudit.create({
      data: { actor, section, rowCount },
    });
  }

  async list(before?: number) {
    const pageSize = 25;
    const rows = await this.prisma.dataExportAudit.findMany({
      where: before === undefined ? undefined : { id: { lt: before } },
      orderBy: { id: "desc" },
      take: pageSize + 1,
    });
    const entries = rows.slice(0, pageSize);
    return {
      entries,
      nextBefore: rows.length > pageSize ? entries[pageSize - 1].id : null,
    };
  }
}
