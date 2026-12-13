import type {Metadata} from 'next';import './globals.css';
export const metadata:Metadata={title:'Supplywise — Keputusan Supplier',description:'Evaluasi supplier yang transparan dengan TOPSIS dan Borda.'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="id"><body>{children}</body></html>;}
