import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';

function slugify(value: string): string { return value.toLocaleLowerCase('vi-VN').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''); }

@Injectable()
export class WordPacksService {
  constructor(private readonly prisma: PrismaService) {}
  list() { return this.prisma.wordPack.findMany({ include: { _count: { select: { pairs: true } } }, orderBy: { name: 'asc' } }); }
  get(id: string) { return this.prisma.wordPack.findUniqueOrThrow({ where: { id }, include: { pairs: true } }); }
  create(body: { name: string; description: string; language?: string }) { return this.prisma.wordPack.create({ data: { name: body.name, slug: slugify(body.name), description: body.description, language: body.language ?? 'vi' } }); }
  update(id: string, body: { name?: string; description?: string }) { return this.prisma.wordPack.update({ where: { id }, data: body }); }
  async remove(id: string) { await this.prisma.wordPack.delete({ where: { id } }); return { deleted: true }; }
}
