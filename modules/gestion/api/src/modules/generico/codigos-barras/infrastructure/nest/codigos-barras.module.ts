import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CodigoBarrasRepository } from '../../domain/codigo-barras.repository';
import { ConsultarCodigoBarrasUseCase, FuenteExternaCodigos } from '../../application/consultar-codigo-barras.use-case';
import { RegistrarCodigoBarrasUseCase } from '../../application/registrar-codigo-barras.use-case';
import { CodigoBarrasOrmEntity } from '../persistence/typeorm/codigo-barras.orm-entity';
import { TypeOrmCodigoBarrasRepository } from '../persistence/typeorm/typeorm-codigo-barras.repository';
import { OpenFoodFactsClient } from '../off/open-food-facts.client';
import { CodigoBarrasController } from '../http/codigo-barras.controller';

@Module({
  imports: [TypeOrmModule.forFeature([CodigoBarrasOrmEntity])],
  controllers: [CodigoBarrasController],
  providers: [
    { provide: CodigoBarrasRepository, useClass: TypeOrmCodigoBarrasRepository },
    { provide: FuenteExternaCodigos, useClass: OpenFoodFactsClient },
    {
      provide: ConsultarCodigoBarrasUseCase,
      useFactory: (repo: CodigoBarrasRepository, externa: FuenteExternaCodigos) =>
        new ConsultarCodigoBarrasUseCase(repo, externa),
      inject: [CodigoBarrasRepository, FuenteExternaCodigos],
    },
    {
      provide: RegistrarCodigoBarrasUseCase,
      useFactory: (repo: CodigoBarrasRepository) => new RegistrarCodigoBarrasUseCase(repo),
      inject: [CodigoBarrasRepository],
    },
  ],
})
export class CodigosBarrasModule {}
