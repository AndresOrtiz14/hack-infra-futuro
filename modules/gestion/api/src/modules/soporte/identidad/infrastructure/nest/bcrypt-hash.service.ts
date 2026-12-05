import * as bcrypt from 'bcrypt';
import { HashService } from '@modules/identidad/application/auth/iniciar-sesion.use-case';

export class BcryptHashService implements HashService { 
    async verificar(plaintext: string, hash: string): Promise<boolean> {
        return bcrypt.compare(plaintext, hash);
    }
        async hashear(plaintext: string ): Promise<string>{ 
            return bcrypt.hash(plaintext,10);
        }
    }
